import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { EVENT_LIMITS, type ManagedEvent, type Quote } from '../../contracts/events.js';
import { FREE_EVENTS } from '../../contracts/workspaces.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  attempts,
  eventQuestions,
  events,
  orders,
  prices,
  questions,
  workspaces,
  type ScoringFormat,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import type { SessionUser } from '../auth/index.js';
import { missingParts } from '../authoring/authoring.service.js';
import { eventStandings } from '../contests/contests.service.js';
import { roleIn } from '../workspaces/workspaces.service.js';

type Db = Database | Transaction;
type EventRow = typeof events.$inferSelect;
type WorkspaceRow = typeof workspaces.$inferSelect;

const notFound = () => new AppError('NOT_FOUND', "This event doesn't exist.");
const invalid = (fields: Record<string, string>) =>
  new AppError('VALIDATION_FAILED', undefined, { fields });
const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;

/**
 * Weekly contests belong to no account; admins run them with the same tools
 * (RANK-1). They use this in place of a workspace ID.
 */
export const WEEKLY = 'weekly';

/** The person's account and role; another account's event is a 404 (AC-CON-1.1). */
export async function access(db: Db, user: SessionUser, workspaceId: string, edit: boolean) {
  if (workspaceId === WEEKLY) {
    if (user.role !== 'ADMIN') throw new AppError('NOT_FOUND', 'No such account.');
    return { role: 'OWNER' as const, row: null };
  }
  const found = await roleIn(db, user.id, workspaceId);
  if (!found) throw new AppError('NOT_FOUND', 'No such account.');
  if (edit && found.role === 'VIEWER') {
    throw new AppError('NOT_ALLOWED', 'Viewers can look but not change anything.');
  }
  return found;
}

/** Unpaid orders stop working when the event they priced changes (BILL-2). */
export async function closeOpenOrders(tx: Db, eventId: string) {
  await tx
    .update(orders)
    .set({ status: 'EXPIRED' })
    .where(and(eq(orders.eventId, eventId), eq(orders.status, 'CREATED')));
}

/** Events of one account, or the weekly contests. */
const scope = (workspaceId: string) =>
  workspaceId === WEEKLY
    ? and(eq(events.kind, 'WEEKLY'), isNull(events.workspaceId))!
    : eq(events.workspaceId, workspaceId);

export async function loadEvent(db: Db, workspaceId: string, id: string, lock = false) {
  const query = db
    .select()
    .from(events)
    .where(and(eq(events.id, id), scope(workspaceId)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound();
  return row;
}

function draftOnly(event: EventRow) {
  if (event.status !== 'DRAFT') {
    throw new AppError('EVENT_LOCKED', 'Only drafts can be changed this way.');
  }
}

/** "Friday Code Sprint" → "friday-code-sprint-3fa9c1". Short, readable and unique. */
function newSlug(title: string): string {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50)
      .replace(/-+$/, '') || 'event';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

/** Publishing checks from docs/prd.md, section 6.5. */
function checklist(event: EventRow, qs: ManagedEvent['questions']) {
  const now = Date.now();
  const minutes = minutesBetween(event.startsAt, event.endsAt);
  const checks: { key: string; label: string; ok: boolean }[] = [];
  if (event.kind === 'HIRING') {
    checks.push({
      key: 'questions',
      label: 'At least 1 question',
      ok: qs.length >= 1,
    });
    const d = event.durationMinutes ?? 0;
    checks.push({
      key: 'duration',
      label: `Each candidate gets ${EVENT_LIMITS.hiringMinMinutes} minutes to 4 hours`,
      ok: d >= EVENT_LIMITS.hiringMinMinutes && d <= EVENT_LIMITS.hiringMaxMinutes,
    });
    checks.push({
      key: 'window',
      label: `Open for at most ${EVENT_LIMITS.hiringMaxOpenDays} days, and closes in the future`,
      ok: minutes <= EVENT_LIMITS.hiringMaxOpenDays * 24 * 60 && event.endsAt.getTime() > now,
    });
  } else {
    checks.push({
      key: 'questions',
      label: 'At least 1 coding question',
      ok: qs.some((q) => q.type === 'CODING'),
    });
    checks.push({
      key: 'start',
      label: 'Starts in the future',
      ok: event.startsAt.getTime() > now,
    });
    checks.push({
      key: 'duration',
      label: 'Lasts between 15 minutes and 7 days',
      ok: minutes >= EVENT_LIMITS.contestMinMinutes && minutes <= EVENT_LIMITS.contestMaxMinutes,
    });
  }
  checks.push({
    key: 'limit',
    label: `At most ${EVENT_LIMITS.maxQuestions} questions`,
    ok: qs.length <= EVENT_LIMITS.maxQuestions,
  });
  checks.push({
    key: 'ready',
    label: 'Every question is complete, with a reference solution accepted on its current tests',
    ok: qs.every((q) => q.missing.length === 0),
  });
  return checks;
}

async function eventQuestionsOf(db: Db, eventId: string): Promise<ManagedEvent['questions']> {
  const rows = await db
    .select({ link: eventQuestions, q: questions })
    .from(eventQuestions)
    .innerJoin(questions, eq(questions.id, eventQuestions.questionId))
    .where(eq(eventQuestions.eventId, eventId))
    .orderBy(asc(eventQuestions.position));
  return Promise.all(
    rows.map(async (r) => ({
      questionId: r.q.id,
      title: r.q.title,
      type: r.q.type,
      position: r.link.position,
      points: r.link.points,
      missing: await missingParts(db, r.q),
      global: r.q.workspaceId === null && r.q.status === 'PUBLISHED',
    })),
  );
}

async function registeredCount(db: Db, eventId: string) {
  return db.$count(attempts, eq(attempts.eventId, eventId));
}

export async function toManaged(db: Db, event: EventRow): Promise<ManagedEvent> {
  const qs = await eventQuestionsOf(db, event.id);
  return {
    id: event.id,
    kind: event.kind,
    workspaceId: event.workspaceId,
    slug: event.slug,
    title: event.title,
    description: event.description,
    status: event.status,
    scoring: event.scoring,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    durationMinutes: event.durationMinutes,
    maxPeople: event.maxPeople,
    usedFreeEvent: event.usedFreeEvent,
    registered: await registeredCount(db, event.id),
    questions: qs,
    checklist: checklist(event, qs),
    ratingsAppliedAt: event.ratingsAppliedAt?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
  };
}

/** GET /workspaces/:wid/events */
export async function listEvents(db: Database, user: SessionUser, workspaceId: string) {
  await access(db, user, workspaceId, false);
  const rows = await db
    .select({
      event: events,
      questionCount: sql<number>`(SELECT count(*)::int FROM ${eventQuestions} WHERE ${eventQuestions.eventId} = ${events.id})`,
      registered: sql<number>`(SELECT count(*)::int FROM ${attempts} WHERE ${attempts.eventId} = ${events.id})`,
    })
    .from(events)
    .where(scope(workspaceId))
    .orderBy(desc(events.createdAt))
    .limit(200);
  return {
    events: rows.map(({ event: e, questionCount, registered }) => ({
      id: e.id,
      kind: e.kind,
      workspaceId: e.workspaceId,
      slug: e.slug,
      title: e.title,
      status: e.status,
      scoring: e.scoring,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      durationMinutes: e.durationMinutes,
      maxPeople: e.maxPeople,
      usedFreeEvent: e.usedFreeEvent,
      registered,
      questionCount,
      ratingsAppliedAt: e.ratingsAppliedAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

function timesProblem(startsAt: Date, endsAt: Date): Record<string, string> | null {
  if (endsAt.getTime() <= startsAt.getTime()) return { endsAt: 'End after the start.' };
  return null;
}

/** POST /workspaces/:wid/events: a draft. The account type decides contest or hiring test. */
export async function createEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  body: {
    title: string;
    description?: string | undefined;
    scoring?: ScoringFormat | undefined;
    startsAt: string;
    endsAt: string;
    durationMinutes?: number | undefined;
    maxPeople?: number | undefined;
  },
): Promise<ManagedEvent> {
  const { row: ws } = await access(db, user, workspaceId, true);
  if (ws?.status === 'SUSPENDED') throw new AppError('NOT_ALLOWED', 'This account is suspended.');
  const weekly = ws === null;
  const hiring = ws?.type === 'COMPANY';
  const startsAt = new Date(body.startsAt);
  const endsAt = new Date(body.endsAt);
  const problem = timesProblem(startsAt, endsAt);
  if (problem) throw invalid(problem);
  const [row] = await db
    .insert(events)
    .values({
      kind: weekly ? 'WEEKLY' : hiring ? 'HIRING' : 'CLUB',
      workspaceId: weekly ? null : workspaceId,
      slug: newSlug(body.title),
      title: body.title,
      description: body.description ?? '',
      // Weekly contests rank by solved and penalty unless the admin chooses.
      scoring: hiring ? null : (body.scoring ?? (weekly ? 'PENALTY' : 'POINTS')),
      startsAt,
      endsAt,
      durationMinutes: hiring ? (body.durationMinutes ?? 60) : null,
      // No size limit for weekly contests (RANK-1).
      maxPeople: weekly ? null : (body.maxPeople ?? EVENT_LIMITS.freePeople),
      maxQuestions: weekly ? null : EVENT_LIMITS.freeQuestions,
    })
    .returning();
  return toManaged(db, row!);
}

/** GET /workspaces/:wid/events/:id */
export async function getEvent(db: Database, user: SessionUser, workspaceId: string, id: string) {
  await access(db, user, workspaceId, false);
  return toManaged(db, await loadEvent(db, workspaceId, id));
}

/** PATCH /workspaces/:wid/events/:id. Phase 5.6 adds the rules for published events. */
export async function updateEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
  body: {
    title?: string | undefined;
    description?: string | undefined;
    scoring?: ScoringFormat | undefined;
    startsAt?: string | undefined;
    endsAt?: string | undefined;
    durationMinutes?: number | undefined;
    maxPeople?: number | undefined;
  },
): Promise<ManagedEvent> {
  return withTransaction(db, async (tx) => {
    await access(tx, user, workspaceId, true);
    const event = await loadEvent(tx, workspaceId, id, true);
    draftOnly(event);
    const startsAt = body.startsAt ? new Date(body.startsAt) : event.startsAt;
    const endsAt = body.endsAt ? new Date(body.endsAt) : event.endsAt;
    const problem = timesProblem(startsAt, endsAt);
    if (problem) throw invalid(problem);
    const hiring = event.kind === 'HIRING';
    // A changed event needs a new price (BILL-2).
    await closeOpenOrders(tx, id);
    const [row] = await tx
      .update(events)
      .set({
        ...(body.title !== undefined && { title: body.title }),
        ...(body.description !== undefined && { description: body.description }),
        ...(!hiring && body.scoring !== undefined && { scoring: body.scoring }),
        startsAt,
        endsAt,
        ...(hiring &&
          body.durationMinutes !== undefined && {
            durationMinutes: body.durationMinutes,
          }),
        // Weekly contests have no size limit (RANK-1).
        ...(event.kind !== 'WEEKLY' &&
          body.maxPeople !== undefined && { maxPeople: body.maxPeople }),
      })
      .where(eq(events.id, id))
      .returning();
    // Solved and penalty counts every question as one (section 6.2).
    if (row!.scoring === 'PENALTY') {
      await tx.update(eventQuestions).set({ points: 1 }).where(eq(eventQuestions.eventId, row!.id));
    }
    return toManaged(tx, row!);
  });
}

/** DELETE /workspaces/:wid/events/:id: drafts only. */
export async function deleteEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
) {
  await withTransaction(db, async (tx) => {
    await access(tx, user, workspaceId, true);
    draftOnly(await loadEvent(tx, workspaceId, id, true));
    const paid = await tx.$count(orders, and(eq(orders.eventId, id), isNotNull(orders.paidAt)));
    if (paid > 0) {
      throw new AppError(
        'EVENT_LOCKED',
        'A payment was made for this draft. Ask us to refund it before deleting.',
      );
    }
    await tx.delete(orders).where(eq(orders.eventId, id));
    await tx.delete(events).where(eq(events.id, id));
  });
}

/** PUT /workspaces/:wid/events/:id/questions: the account's own questions, in order. */
export async function setEventQuestions(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
  items: { questionId: string; points: number }[],
): Promise<ManagedEvent> {
  return withTransaction(db, async (tx) => {
    await access(tx, user, workspaceId, true);
    const event = await loadEvent(tx, workspaceId, id, true);
    draftOnly(event);
    const ids = items.map((i) => i.questionId);
    if (new Set(ids).size !== ids.length) {
      throw invalid({ questions: 'Each question can be added once.' });
    }
    const own =
      ids.length === 0
        ? []
        : await tx
            .select({ id: questions.id, type: questions.type })
            .from(questions)
            .where(
              and(
                inArray(questions.id, ids),
                workspaceId === WEEKLY
                  ? isNull(questions.workspaceId)
                  : event.kind === 'HIRING'
                    ? // Hiring tests may also use published global questions (HIRE-1).
                      or(
                        eq(questions.workspaceId, workspaceId),
                        and(isNull(questions.workspaceId), eq(questions.status, 'PUBLISHED')),
                      )
                    : eq(questions.workspaceId, workspaceId),
              ),
            );
    // Another account's question, or a platform one, doesn't exist here (AC-CON-2.1).
    if (own.length !== ids.length) throw new AppError('NOT_FOUND', "This question doesn't exist.");
    if (event.kind !== 'HIRING' && own.some((q) => q.type !== 'CODING')) {
      throw invalid({ questions: 'Contests use coding questions only.' });
    }
    await closeOpenOrders(tx, id);
    await tx.delete(eventQuestions).where(eq(eventQuestions.eventId, id));
    if (items.length > 0) {
      await tx.insert(eventQuestions).values(
        items.map((item, i) => ({
          eventId: id,
          questionId: item.questionId,
          position: i + 1,
          // Solved and penalty: every question is worth one (docs/prd.md, section 6.2).
          points: event.scoring === 'PENALTY' ? 1 : item.points,
        })),
      );
    }
    return toManaged(tx, event);
  });
}

async function currentPrices(db: Db, type: WorkspaceRow['type']) {
  const [row] = await db.select().from(prices).where(eq(prices.workspaceType, type));
  return row ?? null;
}

/** What publishing costs (docs/prd.md, section 6.6). */
export async function quoteFor(db: Db, ws: WorkspaceRow, event: EventRow): Promise<Quote> {
  const questionCount = await db.$count(eventQuestions, eq(eventQuestions.eventId, event.id));
  const people = event.maxPeople ?? EVENT_LIMITS.freePeople;
  const freeLeft = FREE_EVENTS - ws.freeEventsUsed;
  const usesFreeEvent = freeLeft > 0;
  const extraQuestions = Math.max(0, questionCount - EVENT_LIMITS.freeQuestions);
  const extraPeople = Math.max(0, people - EVENT_LIMITS.freePeople);
  const p = await currentPrices(db, ws.type);
  const lines: Quote['lines'] = [];
  if (!usesFreeEvent) lines.push({ label: 'Base fee', amountPaise: p?.basePaise ?? 0 });
  else lines.push({ label: 'Free event', amountPaise: 0 });
  if (extraQuestions > 0) {
    lines.push({
      label: `${extraQuestions} extra question${extraQuestions === 1 ? '' : 's'}`,
      amountPaise: extraQuestions * (p?.extraQuestionPaise ?? 0),
    });
  }
  if (extraPeople > 0) {
    lines.push({
      label: `${extraPeople} extra place${extraPeople === 1 ? '' : 's'}`,
      amountPaise: extraPeople * (p?.extraPersonPaise ?? 0),
    });
  }
  const charged = !usesFreeEvent || extraQuestions > 0 || extraPeople > 0;
  const totalPaise = lines.reduce((sum, l) => sum + l.amountPaise, 0);
  return {
    usesFreeEvent,
    freeEventsLeft: freeLeft,
    lines,
    totalPaise,
    payable: !charged || p !== null,
  };
}

/** GET /workspaces/:wid/events/:id/quote */
export async function getQuote(db: Database, user: SessionUser, workspaceId: string, id: string) {
  const { row: ws } = await access(db, user, workspaceId, false);
  if (ws === null) {
    return { usesFreeEvent: false, freeEventsLeft: 0, lines: [], totalPaise: 0, payable: true };
  }
  return quoteFor(db, ws, await loadEvent(db, workspaceId, id));
}

/**
 * POST /workspaces/:wid/events/:id/publish. Every check must pass (AC-CON-4.1). A free
 * event takes one free event with a single guarded UPDATE, so two at once can't share
 * the last one (AC-BILL-1.2); anything charged answers 402 with the quote.
 */
export async function publishEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
): Promise<ManagedEvent> {
  return withTransaction(db, async (tx) => {
    const { row: ws } = await access(tx, user, workspaceId, true);
    if (ws === null) return publishWeekly(tx, workspaceId, id);
    if (ws.status !== 'ACTIVE') {
      throw new AppError(
        'NOT_ALLOWED',
        ws.status === 'PENDING'
          ? 'This account is waiting for approval, so it can’t publish yet.'
          : 'This account can’t publish right now.',
      );
    }
    const event = await loadEvent(tx, workspaceId, id, true);
    draftOnly(event);
    const managed = await toManaged(tx, event);
    const failed = managed.checklist.filter((c) => !c.ok);
    if (failed.length > 0) {
      throw new AppError(
        'NOT_READY_TO_PUBLISH',
        `Not ready yet: ${failed.map((c) => c.label).join('; ')}.`,
      );
    }

    const questionCount = managed.questions.length;
    // Lock the account row, so the free count and the quote agree.
    const [locked] = await tx
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for('update');
    const quote = await quoteFor(tx, locked!, event);
    if (quote.totalPaise > 0 || !quote.payable) {
      if (!quote.payable) {
        throw new AppError(
          'PAID_EVENTS_OFF',
          'This event needs payment, and paid events aren’t open yet. Stay within the free limits.',
        );
      }
      throw new AppError(
        'PAYMENT_REQUIRED',
        `Publishing costs ₹${(quote.totalPaise / 100).toFixed(2)}.`,
      );
    }
    if (quote.usesFreeEvent) {
      const taken = await tx
        .update(workspaces)
        .set({ freeEventsUsed: sql`${workspaces.freeEventsUsed} + 1` })
        .where(and(eq(workspaces.id, workspaceId), lt(workspaces.freeEventsUsed, FREE_EVENTS)))
        .returning({ id: workspaces.id });
      if (taken.length === 0) {
        throw new AppError('PAYMENT_REQUIRED', 'The last free event was just used.');
      }
    }
    const p = await currentPrices(tx, ws.type);
    const [row] = await tx
      .update(events)
      .set({
        status: 'PUBLISHED',
        usedFreeEvent: quote.usesFreeEvent,
        maxQuestions: Math.max(questionCount, EVENT_LIMITS.freeQuestions),
        priceSnapshot: p
          ? {
              basePaise: p.basePaise,
              extraQuestionPaise: p.extraQuestionPaise,
              extraPersonPaise: p.extraPersonPaise,
            }
          : null,
      })
      .where(eq(events.id, id))
      .returning();
    return toManaged(tx, row!);
  });
}

/** Weekly contests are free and have no limits; the checks still apply. */
async function publishWeekly(tx: Transaction, workspaceId: string, id: string) {
  const event = await loadEvent(tx, workspaceId, id, true);
  draftOnly(event);
  const failed = (await toManaged(tx, event)).checklist.filter((c) => !c.ok);
  if (failed.length > 0) {
    throw new AppError(
      'NOT_READY_TO_PUBLISH',
      `Not ready yet: ${failed.map((c) => c.label).join('; ')}.`,
    );
  }
  const [row] = await tx
    .update(events)
    .set({ status: 'PUBLISHED' })
    .where(eq(events.id, id))
    .returning();
  return toManaged(tx, row!);
}

/**
 * Moves the end later, never earlier (CON-5), within the format's limits. Works
 * before and during the event, not after it has ended.
 */
export async function extendEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
  endsAt: Date,
  now = new Date(),
) {
  await access(db, user, workspaceId, true);
  return withTransaction(db, async (tx) => {
    const event = await loadEvent(tx, workspaceId, id, true);
    if (event.status !== 'PUBLISHED') {
      throw new AppError('EVENT_LOCKED', 'Only a published event can be extended.');
    }
    if (now >= event.endsAt) throw new AppError('EVENT_ENDED', 'This event has already ended.');
    if (endsAt <= event.endsAt) throw invalid({ endsAt: 'Choose a time after the current end.' });
    const hiring = event.kind === 'HIRING';
    const minutes = minutesBetween(event.startsAt, endsAt);
    if (!hiring && minutes > EVENT_LIMITS.contestMaxMinutes) {
      throw invalid({ endsAt: 'A contest can last at most 7 days.' });
    }
    if (hiring && minutes > EVENT_LIMITS.hiringMaxOpenDays * 24 * 60) {
      throw invalid({ endsAt: 'A hiring test can stay open at most 30 days.' });
    }
    const [row] = await tx.update(events).set({ endsAt }).where(eq(events.id, id)).returning();
    return toManaged(tx, row!);
  });
}

/**
 * Cancels a published contest before it starts, or a hiring test before any
 * candidate begins (CON-6). Registrations are released and a free event is
 * given back. Paid events are refunded with payments (BILL-6).
 */
export async function cancelEvent(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
  now = new Date(),
) {
  await access(db, user, workspaceId, true);
  return withTransaction(db, async (tx) => {
    const event = await loadEvent(tx, workspaceId, id, true);
    if (event.status !== 'PUBLISHED') {
      throw new AppError('EVENT_LOCKED', 'Only a published event can be cancelled.');
    }
    if (event.kind === 'HIRING') {
      const begun = await tx.$count(
        attempts,
        and(eq(attempts.eventId, id), sql`${attempts.startedAt} IS NOT NULL`),
      );
      if (begun > 0) {
        throw new AppError(
          'EVENT_LOCKED',
          'A candidate has already begun, so it can’t be cancelled.',
        );
      }
    } else if (now >= event.startsAt) {
      throw new AppError('EVENT_LOCKED', 'A contest can’t be cancelled once it has started.');
    }
    await tx.delete(attempts).where(eq(attempts.eventId, id));
    if (event.usedFreeEvent && event.workspaceId) {
      await tx
        .update(workspaces)
        .set({ freeEventsUsed: sql`greatest(${workspaces.freeEventsUsed} - 1, 0)` })
        .where(eq(workspaces.id, event.workspaceId));
    }
    const [row] = await tx
      .update(events)
      .set({ status: 'CANCELLED', usedFreeEvent: false })
      .where(eq(events.id, id))
      .returning();
    return toManaged(tx, row!);
  });
}

/** A contest's standings for the account running it (CON-11): everyone, any time after start. */
export async function eventResults(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
  now = new Date(),
) {
  await access(db, user, workspaceId, false);
  const event = await loadEvent(db, workspaceId, id);
  if (event.kind === 'HIRING' || event.status !== 'PUBLISHED') {
    throw new AppError('NOT_FOUND', 'Results are for published contests.');
  }
  if (now < event.startsAt) {
    throw new AppError('EVENT_NOT_STARTED', 'Results appear once the contest starts.');
  }
  const { rows, ...rest } = await eventStandings(db, event, now);
  return { ...rest, items: rows.map(({ userId: _id, ...row }) => row), total: rows.length };
}

/** A spreadsheet cell: quoted, and safe from formula injection in Excel and Sheets. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== String(value) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function eventResultsCsv(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  id: string,
) {
  const results = await eventResults(db, user, workspaceId, id);
  const penalty = results.scoring === 'PENALTY';
  const header = [
    'rank',
    'username',
    penalty ? 'solved' : 'points',
    penalty ? 'penalty_minutes' : 'time_seconds',
    ...results.questions.flatMap((q) => [`q${q.position}_solved_seconds`, `q${q.position}_wrong`]),
  ];
  const lines = results.items.map((r) => {
    const cells = new Map(r.questions.map((c) => [c.position, c]));
    return [
      r.rank,
      r.username,
      penalty ? r.solved : r.points,
      penalty ? r.penalty : r.lastSolvedSeconds,
      ...results.questions.flatMap((q) => [
        cells.get(q.position)?.solvedSeconds ?? null,
        cells.get(q.position)?.wrongAttempts ?? 0,
      ]),
    ];
  });
  return [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
