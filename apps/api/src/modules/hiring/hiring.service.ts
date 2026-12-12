import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type {
  CandidateReport,
  HiringResults,
  hiringInviteSchema,
  inviteCheckSchema,
  inviteListSchema,
} from '../../contracts/hiring.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  attemptQuestions,
  attempts,
  eventQuestions,
  events,
  integritySignals,
  invites,
  submissions,
  userEmails,
  users,
  workspaces,
} from '../../db/schema/index.js';
import type { Mailer } from '../../email/mailer.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import { recordAudit } from '../admin/audit.js';
import type { SessionUser } from '../auth/index.js';
import { sendLater } from '../auth/email-links.service.js';
import { hashToken } from '../auth/sessions.js';
import { access, loadEvent } from '../events/events.service.js';
import { marking } from '../mock/mock.service.js';
import { hiringInviteEmail } from './emails.js';

export type HiringDeps = { db: Database; mailer: Mailer; appOrigin: string };
type Db = Database | Transaction;
type EventRow = typeof events.$inferSelect;
type AttemptRow = typeof attempts.$inferSelect;

/** Candidate data is kept this long after the test closes (HIRE-7, OPEN-6). */
export const KEEP_DAYS = 180;
const DAY = 86_400_000;

const emailCheck = z.email();
const notFound = () => new AppError('NOT_FOUND', "This test doesn't exist.");
const badLink = () => new AppError('NOT_FOUND', 'This link has expired or doesn’t exist.');

/** The notice shown before a candidate starts (HIRE-4, docs/security.md). */
export const RECORDING_NOTICE = [
  'We record when you switch away from this tab, and when you paste into an answer, with the time. Pasted text isn’t stored separately.',
  'Your answers, code, time per question and these records go to the company that invited you. They don’t see your other activity on CodePlatform.',
  `Everything from this test is deleted ${KEEP_DAYS} days after it closes, or sooner if the company deletes it.`,
];

async function hiringEvent(db: Db, user: SessionUser, wid: string, id: string, edit: boolean) {
  await access(db, user, wid, edit);
  const event = await loadEvent(db, wid, id);
  if (event.kind !== 'HIRING') throw notFound();
  return event;
}

const placesOf = (event: EventRow) => event.maxPeople ?? 30;

/** Splits a list into valid, invalid and repeated addresses (AC-HIRE-2.2). */
async function sortEmails(db: Db, event: EventRow, raw: string[]) {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  const repeated: string[] = [];
  for (const line of raw) {
    const email = line.trim().toLowerCase();
    if (!email) continue;
    if (!emailCheck.safeParse(email).success) {
      invalid.push(line.trim());
      continue;
    }
    if (seen.has(email)) {
      if (!repeated.includes(email)) repeated.push(email);
      continue;
    }
    seen.add(email);
    valid.push(email);
  }
  const existing = valid.length
    ? (
        await db
          .select({ email: invites.email })
          .from(invites)
          .where(and(eq(invites.eventId, event.id), inArray(invites.email, valid)))
      ).map((r) => r.email)
    : [];
  const used = await db.$count(invites, eq(invites.eventId, event.id));
  return {
    valid: valid.filter((e) => !existing.includes(e)),
    invalid,
    repeated,
    alreadyInvited: existing,
    placesLeft: Math.max(0, placesOf(event) - used),
  };
}

/** POST .../invites/check: what a list would do, without sending (AC-HIRE-2.2). */
export async function checkInvites(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
  emails: string[],
): Promise<z.infer<typeof inviteCheckSchema>> {
  const event = await hiringEvent(db, user, wid, id, true);
  return sortEmails(db, event, emails);
}

function openForInvites(event: EventRow, now: Date) {
  if (event.status !== 'PUBLISHED') {
    throw new AppError('EVENT_LOCKED', 'Publish the test before inviting candidates.');
  }
  if (event.endsAt <= now) throw new AppError('EVENT_LOCKED', 'This test has closed.');
}

/** POST .../invites: one private link per address; a repeat sends a fresh link (HIRE-2). */
export async function sendInvites(
  deps: HiringDeps,
  log: Logger,
  user: SessionUser,
  wid: string,
  id: string,
  emails: string[],
  now = new Date(),
) {
  const { db } = deps;
  const sent = await withTransaction(db, async (tx) => {
    await access(tx, user, wid, true);
    const event = await loadEvent(tx, wid, id, true);
    if (event.kind !== 'HIRING') throw notFound();
    openForInvites(event, now);
    const sorted = await sortEmails(tx, event, emails);
    if (sorted.invalid.length > 0) {
      throw new AppError('VALIDATION_FAILED', undefined, {
        fields: { emails: `Fix these first: ${sorted.invalid.slice(0, 5).join(', ')}` },
      });
    }
    if (sorted.valid.length > sorted.placesLeft) {
      throw new AppError(
        'EVENT_FULL',
        `Only ${sorted.placesLeft} place${sorted.placesLeft === 1 ? '' : 's'} left.`,
      );
    }
    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, wid));
    const out: { email: string; token: string }[] = [];
    for (const email of [...sorted.valid, ...sorted.alreadyInvited]) {
      const token = randomBytes(32).toString('base64url');
      await tx
        .insert(invites)
        .values({ eventId: id, email, tokenHash: hashToken(token), sentAt: now })
        .onConflictDoUpdate({
          target: [invites.eventId, invites.email],
          set: { tokenHash: hashToken(token), sentAt: now },
        });
      out.push({ email, token });
    }
    return { out, event, company: ws!.name };
  });
  for (const { email, token } of sent.out) {
    sendLater(
      deps.mailer,
      log,
      hiringInviteEmail({
        to: email,
        company: sent.company,
        title: sent.event.title,
        minutes: sent.event.durationMinutes ?? 0,
        closesAt: sent.event.endsAt,
        url: `${deps.appOrigin}/hiring/${token}`,
      }),
      'hiring-invite',
    );
  }
  return listInvites(db, user, wid, id);
}

const stateOf = (a: Pick<AttemptRow, 'finishedAt' | 'deadlineAt'> | null, now = Date.now()) =>
  !a
    ? ('INVITED' as const)
    : a.finishedAt || (a.deadlineAt && a.deadlineAt.getTime() <= now)
      ? ('FINISHED' as const)
      : ('IN_PROGRESS' as const);

/** GET .../invites. */
export async function listInvites(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
): Promise<z.infer<typeof inviteListSchema>> {
  const event = await hiringEvent(db, user, wid, id, false);
  const rows = await db
    .select({ invite: invites, attempt: attempts })
    .from(invites)
    .leftJoin(attempts, eq(attempts.id, invites.attemptId))
    .where(eq(invites.eventId, id))
    .orderBy(asc(invites.email));
  return {
    invites: rows.map(({ invite, attempt }) => ({
      id: invite.id,
      email: invite.email,
      state: stateOf(attempt),
      attemptId: invite.attemptId,
      sentAt: invite.sentAt?.toISOString() ?? null,
    })),
    placesLeft: Math.max(0, placesOf(event) - rows.length),
  };
}

/** DELETE .../invites/:inviteId: frees the place if the candidate hasn't started. */
export async function removeInvite(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
  inviteId: string,
) {
  await hiringEvent(db, user, wid, id, true);
  const [row] = await db
    .select()
    .from(invites)
    .where(and(eq(invites.id, inviteId), eq(invites.eventId, id)));
  if (!row) throw new AppError('NOT_FOUND', 'No such invite.');
  if (row.attemptId) {
    throw new AppError('NOT_ALLOWED', 'This candidate has started; delete their results instead.');
  }
  await db.delete(invites).where(eq(invites.id, inviteId));
}

/** The invite behind a link, for the signed-in person with that verified email (AC-HIRE-2.1). */
async function inviteFor(db: Db, user: SessionUser, token: string, lock = false) {
  const query = db
    .select({ invite: invites, event: events, company: workspaces.name })
    .from(invites)
    .innerJoin(events, eq(events.id, invites.eventId))
    .innerJoin(workspaces, eq(workspaces.id, events.workspaceId))
    .where(and(eq(invites.tokenHash, hashToken(token)), eq(events.status, 'PUBLISHED')));
  const [row] = lock ? await query.for('update', { of: invites }) : await query;
  if (!row) throw badLink();
  const [email] = await db
    .select({ verifiedAt: userEmails.verifiedAt })
    .from(userEmails)
    .where(and(eq(userEmails.userId, user.id), eq(userEmails.email, row.invite.email)));
  if (!email?.verifiedAt) {
    throw new AppError(
      'NOT_ALLOWED',
      'This link is for another email address. Sign in with the address it was sent to, or add and verify it in Settings.',
    );
  }
  return row;
}

/** GET /hiring-invites/:token: the start page (HIRE-3, HIRE-4). */
export async function viewInvite(
  db: Database,
  user: SessionUser,
  token: string,
  now = new Date(),
): Promise<z.infer<typeof hiringInviteSchema>> {
  const { invite, event, company } = await inviteFor(db, user, token);
  const attempt = invite.attemptId
    ? ((await db.select().from(attempts).where(eq(attempts.id, invite.attemptId)))[0] ?? null)
    : null;
  const st = stateOf(attempt, now.getTime());
  return {
    company,
    title: event.title,
    description: event.description,
    durationMinutes: event.durationMinutes ?? 0,
    opensAt: event.startsAt.toISOString(),
    closesAt: event.endsAt.toISOString(),
    questionCount: await db.$count(eventQuestions, eq(eventQuestions.eventId, event.id)),
    state:
      st !== 'INVITED'
        ? st
        : now < event.startsAt
          ? 'NOT_OPEN'
          : now >= event.endsAt
            ? 'CLOSED'
            : 'OPEN',
    attemptId: attempt?.id ?? null,
    notice: RECORDING_NOTICE,
    serverTime: now.toISOString(),
  };
}

/**
 * POST /hiring-invites/:token/start: once, with consent, any time in the open period,
 * for the full length even near the close (AC-HIRE-3.1, 3.2, 4.1).
 */
export async function startHiring(
  db: Database,
  user: SessionUser,
  token: string,
  now = new Date(),
) {
  return withTransaction(db, async (tx) => {
    const { invite, event } = await inviteFor(tx, user, token, true);
    if (invite.attemptId) {
      const [a] = await tx.select().from(attempts).where(eq(attempts.id, invite.attemptId));
      if (a && stateOf(a, now.getTime()) === 'IN_PROGRESS') return { attemptId: a.id };
      throw new AppError('ATTEMPT_FINISHED', 'You’ve already taken this test.');
    }
    if (now < event.startsAt) throw new AppError('EVENT_NOT_STARTED', 'This test isn’t open yet.');
    if (now >= event.endsAt) throw new AppError('EVENT_LOCKED', 'This test has closed.');
    const already = await tx
      .select({ id: attempts.id })
      .from(attempts)
      .where(and(eq(attempts.eventId, event.id), eq(attempts.userId, user.id)));
    if (already.length > 0) {
      throw new AppError('ATTEMPT_FINISHED', 'You’ve already taken this test.');
    }
    const [attempt] = await tx
      .insert(attempts)
      .values({
        kind: 'HIRING',
        userId: user.id,
        eventId: event.id,
        consentAt: now,
        startedAt: now,
        deadlineAt: new Date(now.getTime() + (event.durationMinutes ?? 0) * 60_000),
      })
      .returning();
    const qs = await tx
      .select()
      .from(eventQuestions)
      .where(eq(eventQuestions.eventId, event.id))
      .orderBy(asc(eventQuestions.position));
    if (qs.length > 0) {
      await tx.insert(attemptQuestions).values(
        qs.map((q) => ({
          attemptId: attempt!.id,
          questionId: q.questionId,
          position: q.position,
          points: q.points,
        })),
      );
    }
    await tx.update(invites).set({ attemptId: attempt!.id }).where(eq(invites.id, invite.id));
    return { attemptId: attempt!.id };
  });
}

async function signalCounts(db: Db, attemptIds: string[]) {
  if (attemptIds.length === 0) return new Map<string, { tab: number; paste: number }>();
  const rows = await db
    .select({
      attemptId: integritySignals.attemptId,
      kind: integritySignals.kind,
      n: sql<number>`count(*)::int`,
    })
    .from(integritySignals)
    .where(inArray(integritySignals.attemptId, attemptIds))
    .groupBy(integritySignals.attemptId, integritySignals.kind);
  const out = new Map<string, { tab: number; paste: number }>();
  for (const r of rows) {
    const c = out.get(r.attemptId) ?? { tab: 0, paste: 0 };
    if (r.kind === 'TAB_HIDDEN') c.tab = r.n;
    else c.paste = r.n;
    out.set(r.attemptId, c);
  }
  return out;
}

async function maxScoreOf(db: Db, eventId: string) {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${eventQuestions.points}), 0)::int` })
    .from(eventQuestions)
    .where(eq(eventQuestions.eventId, eventId));
  return row?.total ?? 0;
}

/** GET .../results for a hiring test: every candidate, ranked by score then time (HIRE-5). */
export async function hiringResults(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
): Promise<HiringResults> {
  const event = await hiringEvent(db, user, wid, id, false);
  const maxScore = await maxScoreOf(db, id);
  const rows = await db
    .select({ invite: invites, attempt: attempts, username: users.username })
    .from(invites)
    .leftJoin(attempts, eq(attempts.id, invites.attemptId))
    .leftJoin(users, eq(users.id, attempts.userId))
    .where(eq(invites.eventId, id));
  const counts = await signalCounts(
    db,
    rows.flatMap((r) => (r.attempt ? [r.attempt.id] : [])),
  );
  const scored = await Promise.all(
    rows.map(async ({ invite, attempt, username }) => {
      const state = stateOf(attempt);
      const finished = attempt && state === 'FINISHED';
      const score = finished
        ? (await marking(db, attempt)).reduce((n, m) => n + m.earned, 0)
        : null;
      const end = attempt ? (attempt.finishedAt ?? attempt.deadlineAt!) : null;
      const c = attempt ? counts.get(attempt.id) : undefined;
      return {
        rank: null as number | null,
        attemptId: attempt?.id ?? null,
        inviteId: invite.id,
        email: invite.email,
        username: username ?? null,
        state,
        score,
        maxScore,
        startedAt: attempt?.startedAt?.toISOString() ?? null,
        secondsUsed:
          finished && end
            ? Math.round((end.getTime() - attempt.startedAt!.getTime()) / 1000)
            : null,
        tabSwitches: c?.tab ?? 0,
        pastes: c?.paste ?? 0,
      };
    }),
  );
  const finished = scored
    .filter((r) => r.score !== null)
    .sort((a, b) => b.score! - a.score! || a.secondsUsed! - b.secondsUsed!);
  finished.forEach((r, i) => {
    const prev = finished[i - 1];
    r.rank = prev?.score === r.score && prev.secondsUsed === r.secondsUsed ? prev.rank : i + 1;
  });
  const order = { FINISHED: 0, IN_PROGRESS: 1, INVITED: 2 } as const;
  const rest = scored
    .filter((r) => r.score === null)
    .sort((a, b) => order[a.state] - order[b.state] || a.email.localeCompare(b.email));
  return {
    maxScore,
    closesAt: event.endsAt.toISOString(),
    deleteAfter: new Date(event.endsAt.getTime() + KEEP_DAYS * DAY).toISOString(),
    items: [...finished, ...rest],
  };
}

/** GET .../candidates/:attemptId: answers, code, time and signals (HIRE-5). */
export async function candidateReport(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
  attemptId: string,
): Promise<CandidateReport> {
  await hiringEvent(db, user, wid, id, false);
  const [row] = await db
    .select({ attempt: attempts, invite: invites, username: users.username })
    .from(attempts)
    .innerJoin(invites, eq(invites.attemptId, attempts.id))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(eq(attempts.id, attemptId), eq(attempts.eventId, id)));
  if (!row) throw new AppError('NOT_FOUND', 'No such candidate.');
  const { attempt } = row;
  if (stateOf(attempt) !== 'FINISHED') {
    throw new AppError('NOT_ALLOWED', 'The report opens when the candidate finishes.');
  }
  const marked = await marking(db, attempt);
  const end = attempt.finishedAt ?? attempt.deadlineAt!;
  const lastSubmits = await db
    .select({
      questionId: submissions.questionId,
      code: submissions.code,
      language: submissions.language,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.attemptId, attempt.id),
        eq(submissions.mode, 'SUBMIT'),
        sql`${submissions.receivedAt} <= ${end}`,
      ),
    )
    .orderBy(desc(submissions.receivedAt));
  const signals = await db
    .select()
    .from(integritySignals)
    .where(eq(integritySignals.attemptId, attempt.id))
    .orderBy(asc(integritySignals.occurredAt));
  return {
    attemptId: attempt.id,
    email: row.invite.email,
    username: row.username,
    startedAt: attempt.startedAt!.toISOString(),
    finishedAt: attempt.finishedAt?.toISOString() ?? null,
    deadlineAt: attempt.deadlineAt!.toISOString(),
    score: marked.reduce((n, m) => n + m.earned, 0),
    maxScore: marked.reduce((n, m) => n + m.aq.points, 0),
    questions: marked.map((m) => {
      const last = lastSubmits.find((s) => s.questionId === m.q.id);
      return {
        position: m.aq.position,
        type: m.q.type,
        title: m.q.title,
        points: m.aq.points,
        earned: m.earned,
        secondsSpent: m.secondsSpent,
        verdict: m.verdict,
        submits: m.submits,
        code: last?.code ?? null,
        language: last?.language ?? null,
        options: m.options,
      };
    }),
    signals: signals.map((s) => ({
      kind: s.kind,
      questionId: s.questionId,
      size: s.size,
      occurredAt: s.occurredAt.toISOString(),
    })),
  };
}

/** A spreadsheet cell: quoted, and safe from formula injection. */
function cell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== String(value) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** GET .../results.csv for a hiring test: the same rows as the page (AC-HIRE-5.1). */
export async function hiringResultsCsv(db: Database, user: SessionUser, wid: string, id: string) {
  const results = await hiringResults(db, user, wid, id);
  const header = [
    'rank',
    'email',
    'username',
    'state',
    'score',
    'max_score',
    'started_at',
    'seconds_used',
    'tab_switches',
    'pastes',
  ];
  const lines = results.items.map((r) =>
    [
      r.rank,
      r.email,
      r.username,
      r.state,
      r.score,
      r.maxScore,
      r.startedAt,
      r.secondsUsed,
      r.tabSwitches,
      r.pastes,
    ]
      .map(cell)
      .join(','),
  );
  return [header.join(','), ...lines].join('\r\n') + '\r\n';
}

/** DELETE .../candidates/:attemptId: owner only; answers, code, signals and invite go (HIRE-7). */
export async function deleteCandidate(
  db: Database,
  user: SessionUser,
  wid: string,
  id: string,
  attemptId: string,
) {
  const { role } = await access(db, user, wid, true);
  if (role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can delete results.');
  const event = await loadEvent(db, wid, id);
  if (event.kind !== 'HIRING') throw notFound();
  await withTransaction(db, async (tx) => {
    await tx.delete(invites).where(and(eq(invites.eventId, id), eq(invites.attemptId, attemptId)));
    const gone = await tx
      .delete(attempts)
      .where(and(eq(attempts.id, attemptId), eq(attempts.eventId, id)))
      .returning({ id: attempts.id });
    if (gone.length === 0) throw new AppError('NOT_FOUND', 'No such candidate.');
    await recordAudit(tx, {
      actorId: user.id,
      action: 'hiring.delete-candidate',
      targetType: 'event',
      targetId: id,
      reason: null,
      details: { attemptId },
    });
  });
}

/** Deletes candidate data 180 days after a hiring test closed (AC-HIRE-7.1). */
export async function deleteOldCandidates(db: Database, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY);
  const old = db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.kind, 'HIRING'), lt(events.endsAt, cutoff)));
  return withTransaction(db, async (tx) => {
    const gone = await tx
      .delete(attempts)
      .where(and(eq(attempts.kind, 'HIRING'), inArray(attempts.eventId, old)))
      .returning({ id: attempts.id });
    await tx.delete(invites).where(inArray(invites.eventId, old));
    return gone.length;
  });
}
