import { and, asc, count, desc, eq, gt, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  ContestDetail,
  Leaderboard,
  ContestSummary,
  contestQuerySchema,
  contestQuestionSchema,
} from '../../contracts/contests.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  attempts,
  eventQuestions,
  events,
  questions,
  submissions,
  tests,
  users,
  workspaces,
} from '../../db/schema/index.js';
import { languages, signatureSchema, starterCode } from '../../harness/index.js';
import { AppError } from '../../http/errors.js';
import type { SessionUser } from '../auth/index.js';
import { roleIn } from '../workspaces/workspaces.service.js';
import { standings } from './standings.js';

type Db = Database | Transaction;
type EventRow = typeof events.$inferSelect;

const notFound = () => new AppError('NOT_FOUND', "This contest doesn't exist.");

/** Club and weekly contests people can see: published, or cancelled after publishing. */
const visible = and(ne(events.kind, 'HIRING'), inArray(events.status, ['PUBLISHED', 'CANCELLED']))!;

export function phaseOf(event: Pick<EventRow, 'startsAt' | 'endsAt'>, now: Date) {
  if (now < event.startsAt) return 'UPCOMING' as const;
  if (now < event.endsAt) return 'RUNNING' as const;
  return 'ENDED' as const;
}

const registeredCount = sql<number>`(SELECT count(*)::int FROM ${attempts} WHERE ${attempts.eventId} = ${events.id})`;
const questionCount = sql<number>`(SELECT count(*)::int FROM ${eventQuestions} WHERE ${eventQuestions.eventId} = ${events.id})`;

const summaryColumns = {
  event: events,
  host: workspaces.name,
  registered: registeredCount,
  questionCount,
};

type SummaryRow = {
  event: EventRow;
  host: string | null;
  registered: number;
  questionCount: number;
};

function toSummary(row: SummaryRow, now: Date): ContestSummary {
  const e = row.event;
  return {
    slug: e.slug,
    title: e.title,
    kind: e.kind as 'CLUB' | 'WEEKLY',
    host: e.kind === 'WEEKLY' ? null : row.host,
    scoring: e.scoring ?? 'POINTS',
    startsAt: e.startsAt.toISOString(),
    endsAt: e.endsAt.toISOString(),
    phase: phaseOf(e, now),
    questionCount: row.questionCount,
    registered: row.registered,
    placesLeft: e.maxPeople === null ? null : Math.max(0, e.maxPeople - row.registered),
    cancelled: e.status === 'CANCELLED',
  };
}

/** Upcoming and running first, soonest first; then ended, newest first. */
export async function listContests(
  db: Database,
  query: z.infer<typeof contestQuerySchema>,
  now = new Date(),
): Promise<{ contests: ContestSummary[] }> {
  const filters: SQL[] = [visible];
  if (query.kind) filters.push(eq(events.kind, query.kind));
  if (query.phase === 'UPCOMING') filters.push(gt(events.startsAt, now));
  if (query.phase === 'RUNNING') filters.push(lte(events.startsAt, now), gt(events.endsAt, now));
  if (query.phase === 'ENDED') filters.push(lte(events.endsAt, now));
  const rows = await db
    .select(summaryColumns)
    .from(events)
    .leftJoin(workspaces, eq(workspaces.id, events.workspaceId))
    .where(and(...filters))
    .orderBy(
      sql`CASE WHEN ${events.endsAt} > ${now} THEN 0 ELSE 1 END`,
      sql`CASE WHEN ${events.endsAt} > ${now} THEN ${events.startsAt} END ASC`,
      desc(events.startsAt),
    )
    .limit(100);
  return { contests: rows.map((r) => toSummary(r, now)) };
}

async function bySlug(db: Db, slug: string, lock = false) {
  const query = db
    .select()
    .from(events)
    .where(and(visible, eq(events.slug, slug)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound();
  return row;
}

/** The people running a contest can't enter it (CON-7): members of a club's account, admins for weekly. */
async function isOrganizer(db: Db, user: SessionUser, event: EventRow) {
  if (event.kind === 'WEEKLY') return user.role === 'ADMIN';
  return event.workspaceId !== null && (await roleIn(db, user.id, event.workspaceId)) !== null;
}

async function registrationOf(db: Db, userId: string, eventId: string) {
  const [row] = await db
    .select({ id: attempts.id, createdAt: attempts.createdAt })
    .from(attempts)
    .where(and(eq(attempts.eventId, eventId), eq(attempts.userId, userId)));
  return row ?? null;
}

export async function getContest(
  db: Database,
  user: SessionUser | null,
  slug: string,
  now = new Date(),
): Promise<ContestDetail> {
  const event = await bySlug(db, slug);
  const [row] = await db
    .select(summaryColumns)
    .from(events)
    .leftJoin(workspaces, eq(workspaces.id, events.workspaceId))
    .where(eq(events.id, event.id));
  const registration = user ? await registrationOf(db, user.id, event.id) : null;
  return {
    ...toSummary(row!, now),
    description: event.description,
    serverTime: now.toISOString(),
    registration: registration
      ? { attemptId: registration.id, registeredAt: registration.createdAt.toISOString() }
      : null,
    organizer: user ? await isOrganizer(db, user, event) : false,
  };
}

/**
 * Registers until the end while there are places (CON-7, BILL-3). Repeating it
 * changes nothing. The event row is locked so two people can't take the last place.
 */
export async function register(db: Database, user: SessionUser, slug: string, now = new Date()) {
  return withTransaction(db, async (tx) => {
    const event = await bySlug(tx, slug, true);
    const existing = await registrationOf(tx, user.id, event.id);
    if (existing) return { attemptId: existing.id, registeredAt: existing.createdAt.toISOString() };
    if (event.status === 'CANCELLED')
      throw new AppError('EVENT_ENDED', 'This contest was cancelled.');
    if (now >= event.endsAt) throw new AppError('EVENT_ENDED', 'This contest has ended.');
    if (await isOrganizer(tx, user, event)) {
      throw new AppError('CANNOT_COMPETE', 'People who run a contest can’t enter it.');
    }
    if (event.maxPeople !== null) {
      const [taken] = await tx
        .select({ n: count() })
        .from(attempts)
        .where(eq(attempts.eventId, event.id));
      if (taken!.n >= event.maxPeople) {
        throw new AppError('EVENT_FULL', 'This contest is full.');
      }
    }
    const [created] = await tx
      .insert(attempts)
      .values({ kind: 'CONTEST', userId: user.id, eventId: event.id })
      .returning({ id: attempts.id, createdAt: attempts.createdAt });
    return { attemptId: created!.id, registeredAt: created!.createdAt.toISOString() };
  });
}

/** Withdrawing frees the place, before the start only (CON-7). */
export async function withdraw(db: Database, user: SessionUser, slug: string, now = new Date()) {
  const event = await bySlug(db, slug);
  if (now >= event.startsAt && event.status !== 'CANCELLED') {
    throw new AppError('EVENT_LOCKED', 'You can’t withdraw once the contest has started.');
  }
  await db
    .delete(attempts)
    .where(and(eq(attempts.eventId, event.id), eq(attempts.userId, user.id)));
}

/** Questions open to registered people at the start, all at once (CON-8). */
async function openFor(db: Db, user: SessionUser, slug: string, now: Date) {
  const event = await bySlug(db, slug);
  if (event.status === 'CANCELLED') throw notFound();
  const registration = await registrationOf(db, user.id, event.id);
  const organizer = !registration && (await isOrganizer(db, user, event));
  if (!registration && !organizer) {
    throw new AppError('NOT_REGISTERED', 'Register for this contest to see its questions.');
  }
  if (now < event.startsAt) {
    throw new AppError('EVENT_NOT_STARTED', 'Questions open when the contest starts.');
  }
  return event;
}

export async function contestQuestions(
  db: Database,
  user: SessionUser,
  slug: string,
  now = new Date(),
) {
  const event = await openFor(db, user, slug, now);
  const rows = await db
    .select({
      position: eventQuestions.position,
      points: eventQuestions.points,
      title: questions.title,
    })
    .from(eventQuestions)
    .innerJoin(questions, eq(questions.id, eventQuestions.questionId))
    .where(eq(eventQuestions.eventId, event.id))
    .orderBy(asc(eventQuestions.position));
  return { questions: rows };
}

export async function contestQuestion(
  db: Database,
  user: SessionUser,
  slug: string,
  position: number,
  now = new Date(),
): Promise<z.infer<typeof contestQuestionSchema>> {
  const event = await openFor(db, user, slug, now);
  const [row] = await db
    .select({ q: questions, points: eventQuestions.points })
    .from(eventQuestions)
    .innerJoin(questions, eq(questions.id, eventQuestions.questionId))
    .where(and(eq(eventQuestions.eventId, event.id), eq(eventQuestions.position, position)));
  if (row?.q.type !== 'CODING') throw new AppError('NOT_FOUND', "This question doesn't exist.");
  const q = row.q;
  const signature = signatureSchema.parse(q.signature);
  const samples = await db
    .select({ args: tests.args, expected: tests.expected, explanation: tests.explanation })
    .from(tests)
    .where(and(eq(tests.questionId, q.id), eq(tests.isSample, true)))
    .orderBy(asc(tests.position));
  return {
    questionId: q.id,
    position,
    points: row.points,
    title: q.title,
    statement: q.statement,
    signature,
    samples,
    starterCode: Object.fromEntries(languages.map((l) => [l, starterCode(signature, l)])) as Record<
      (typeof languages)[number],
      string
    >,
    timeLimitMs: q.timeLimitMs,
    memoryLimitMb: q.memoryLimitMb,
    compare: q.compare,
  };
}

const LEADERBOARD_PAGE = 100;

/** Everyone's standing in one event, with usernames, plus the question list. */
export async function eventStandings(db: Db, event: EventRow, now = new Date()) {
  const scoring = event.scoring ?? 'POINTS';
  const [list, submits] = await Promise.all([
    db
      .select({
        position: eventQuestions.position,
        points: eventQuestions.points,
        title: questions.title,
      })
      .from(eventQuestions)
      .innerJoin(questions, eq(questions.id, eventQuestions.questionId))
      .where(eq(eventQuestions.eventId, event.id))
      .orderBy(asc(eventQuestions.position)),
    db
      .select({
        userId: submissions.userId,
        position: eventQuestions.position,
        receivedAt: submissions.receivedAt,
        verdict: submissions.verdict,
      })
      .from(submissions)
      .innerJoin(attempts, eq(attempts.id, submissions.attemptId))
      .innerJoin(
        eventQuestions,
        and(
          eq(eventQuestions.eventId, attempts.eventId),
          eq(eventQuestions.questionId, submissions.questionId),
        ),
      )
      .where(
        and(
          eq(attempts.eventId, event.id),
          eq(submissions.purpose, 'CONTEST'),
          eq(submissions.mode, 'SUBMIT'),
        ),
      ),
  ]);
  const { items, pending } = standings({
    scoring,
    startsAt: event.startsAt,
    points: new Map(list.map((q) => [q.position, scoring === 'PENALTY' ? 1 : q.points])),
    submits,
  });
  const ids = [...new Set(items.map((i) => i.userId))];
  const names = new Map(
    ids.length === 0
      ? []
      : (
          await db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(inArray(users.id, ids))
        ).map((u) => [u.id, u.username]),
  );
  return {
    scoring,
    pending,
    state: now >= event.endsAt && pending === 0 ? ('FINAL' as const) : ('PROVISIONAL' as const),
    questions: list.map((q) => ({ ...q, points: scoring === 'PENALTY' ? 1 : q.points })),
    rows: items.map((i) => ({ ...i, username: names.get(i.userId) ?? 'deleted' })),
  };
}

/**
 * Standings computed once per change, shared by every reader (NFR-3). Readers
 * poll the leaderboard together, so without this each one re-read every Submit
 * of the event. The key is a cheap count and latest time of the event's
 * Submits, so a new Submit or verdict is seen on the very next read.
 */
const standingsCache = new Map<
  string,
  { key: string; standings: Promise<Awaited<ReturnType<typeof eventStandings>>> }
>();
const STANDINGS_CACHE_SIZE = 200;

/**
 * Change checks in flight, by event. Readers who arrive while one runs share
 * it instead of each asking the database, so a burst costs one query.
 */
const stampsInFlight = new Map<string, Promise<string>>();

/** A key that changes whenever a Submit arrives or gets its verdict. */
function standingsKey(db: Db, event: EventRow): Promise<string> {
  const running = stampsInFlight.get(event.id);
  if (running) return running;
  const key = readStandingsKey(db, event).finally(() => stampsInFlight.delete(event.id));
  stampsInFlight.set(event.id, key);
  return key;
}

async function readStandingsKey(db: Db, event: EventRow): Promise<string> {
  const [stamp] = await db
    .select({
      submits: count(),
      latest: sql<
        string | null
      >`max(greatest(${submissions.receivedAt}, ${submissions.judgedAt}))::text`,
    })
    .from(submissions)
    .innerJoin(attempts, eq(attempts.id, submissions.attemptId))
    .where(
      and(
        eq(attempts.eventId, event.id),
        eq(submissions.purpose, 'CONTEST'),
        eq(submissions.mode, 'SUBMIT'),
      ),
    );
  return [
    stamp?.submits ?? 0,
    stamp?.latest ?? '',
    event.scoring,
    event.startsAt.toISOString(),
  ].join('|');
}

async function cachedStandings(db: Db, event: EventRow, now: Date) {
  const key = await standingsKey(db, event);
  let hit = standingsCache.get(event.id);
  if (hit?.key !== key) {
    hit = { key, standings: eventStandings(db, event, now) };
    // A failed read must not stay cached.
    hit.standings.catch(() => standingsCache.delete(event.id));
    standingsCache.delete(event.id);
    standingsCache.set(event.id, hit);
    if (standingsCache.size > STANDINGS_CACHE_SIZE)
      standingsCache.delete(standingsCache.keys().next().value!);
  }
  const standings = await hit.standings;
  // Final or provisional depends on the clock and the end time, so it's never cached.
  return {
    ...standings,
    state:
      now >= event.endsAt && standings.pending === 0
        ? ('FINAL' as const)
        : ('PROVISIONAL' as const),
  };
}

/**
 * The public standings (CON-10), from the start. Provisional while the contest
 * runs or any Submit waits for a verdict; Final after that.
 */
export async function leaderboard(
  db: Database,
  user: SessionUser | null,
  slug: string,
  cursor: number,
  now = new Date(),
): Promise<Leaderboard> {
  const event = await bySlug(db, slug);
  if (event.status === 'CANCELLED') throw notFound();
  if (now < event.startsAt) {
    throw new AppError('EVENT_NOT_STARTED', 'The leaderboard opens when the contest starts.');
  }
  const { rows, ...rest } = await cachedStandings(db, event, now);
  const strip = ({ userId: _id, ...row }: (typeof rows)[number]) => row;
  const mine = user ? rows.find((r) => r.userId === user.id) : undefined;
  return {
    ...rest,
    items: rows.slice(cursor, cursor + LEADERBOARD_PAGE).map(strip),
    me: mine ? strip(mine) : null,
    total: rows.length,
    nextCursor: cursor + LEADERBOARD_PAGE < rows.length ? String(cursor + LEADERBOARD_PAGE) : null,
  };
}
