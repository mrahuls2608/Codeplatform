import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import { events, ratingChanges, users } from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../admin/audit.js';
import type { SessionUser } from '../auth/index.js';
import { eventStandings } from '../contests/contests.service.js';
import { ratingChanges as computeChanges, starsFor, type Change } from './elo.js';

type Db = Database | Transaction;
type EventRow = typeof events.$inferSelect;

/** Before each participant's ratings: their last result from earlier weekly contests. */
async function priorState(db: Db, userIds: string[], beforeEndsAt: Date) {
  if (userIds.length === 0) return new Map<string, { rating: number; rated: number }>();
  const rows = await db
    .select({
      userId: ratingChanges.userId,
      after: ratingChanges.after,
      endsAt: events.endsAt,
    })
    .from(ratingChanges)
    .innerJoin(events, eq(events.id, ratingChanges.eventId))
    .where(and(inArray(ratingChanges.userId, userIds), sql`${events.endsAt} < ${beforeEndsAt}`))
    .orderBy(asc(events.endsAt));
  const state = new Map<string, { rating: number; rated: number }>();
  for (const r of rows) {
    const s = state.get(r.userId);
    state.set(r.userId, { rating: r.after, rated: (s?.rated ?? 0) + 1 });
  }
  return state;
}

/** The changes one weekly contest makes, from its final standings. */
async function changesFor(db: Db, event: EventRow): Promise<Change[]> {
  const { rows } = await eventStandings(db, event);
  const prior = await priorState(
    db,
    rows.map((r) => r.userId),
    event.endsAt,
  );
  return computeChanges(
    rows.map((r) => ({
      userId: r.userId,
      rank: r.rank,
      rating: prior.get(r.userId)?.rating ?? null,
      ratedBefore: prior.get(r.userId)?.rated ?? 0,
    })),
  );
}

/** users.rating is a copy of each person's latest result, kept for sorting. */
async function syncUserRatings(db: Db, userIds: string[]) {
  if (userIds.length === 0) return;
  await db.execute(sql`
    UPDATE ${users} u SET rating = (
      SELECT rc.after FROM ${ratingChanges} rc JOIN ${events} e ON e.id = rc.event_id
      WHERE rc.user_id = u.id ORDER BY e.ends_at DESC LIMIT 1
    )
    WHERE u.id IN (${sql.join(
      userIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})`);
}

async function writeChanges(tx: Transaction, eventId: string, changes: Change[]) {
  if (changes.length > 0) {
    await tx.insert(ratingChanges).values(changes.map((c) => ({ eventId, ...c })));
  }
}

/**
 * Applies a weekly contest's ratings once its standings are final (RANK-2,
 * section 6.4). Only once; a later rejudge is handled by `replayRatings`.
 */
export async function applyRatings(
  db: Database,
  admin: SessionUser,
  eventId: string,
  now = new Date(),
) {
  return withTransaction(db, async (tx) => {
    const [event] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.kind, 'WEEKLY')))
      .for('update');
    if (event?.status !== 'PUBLISHED')
      throw new AppError('NOT_FOUND', "This contest doesn't exist.");
    if (event.ratingsAppliedAt) {
      throw new AppError('ALREADY_DECIDED', 'Ratings were already applied for this contest.');
    }
    if (now < event.endsAt)
      throw new AppError('EVENT_NOT_STARTED', 'The contest hasn’t ended yet.');
    // Contests are rated in the order they ended, so an earlier one can't be skipped.
    const [earlier] = await tx
      .select({ title: events.title })
      .from(events)
      .where(
        and(
          eq(events.kind, 'WEEKLY'),
          eq(events.status, 'PUBLISHED'),
          isNull(events.ratingsAppliedAt),
          sql`${events.endsAt} < ${event.endsAt}`,
        ),
      )
      .limit(1);
    if (earlier) {
      throw new AppError('NOT_ALLOWED', `Apply ratings for “${earlier.title}” first.`);
    }
    const { state, pending } = await eventStandings(tx, event, now);
    if (state !== 'FINAL') {
      throw new AppError(
        'NOT_ALLOWED',
        `Wait until every Submit is judged (${pending} still waiting).`,
      );
    }
    const changes = await changesFor(tx, event);
    await writeChanges(tx, event.id, changes);
    await syncUserRatings(
      tx,
      changes.map((c) => c.userId),
    );
    await tx.update(events).set({ ratingsAppliedAt: now }).where(eq(events.id, event.id));
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'weekly.apply-ratings',
      targetType: 'event',
      targetId: event.id,
      reason: null,
      details: { participants: changes.length },
    });
    return { participants: changes.length };
  });
}

/**
 * If a rejudge changed a rated contest's ranks, that contest and every later
 * one are recalculated in order (section 6.4). Runs as a scheduled task.
 * Returns how many contests were recalculated.
 */
export async function replayRatings(db: Database): Promise<number> {
  return withTransaction(db, async (tx) => {
    // One replay at a time, whichever process runs it.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('replay-ratings'))`);
    const rated = await tx
      .select()
      .from(events)
      .where(and(eq(events.kind, 'WEEKLY'), isNotNull(events.ratingsAppliedAt)))
      .orderBy(asc(events.endsAt));
    let from = -1;
    for (const [i, event] of rated.entries()) {
      const stored = await tx
        .select({ userId: ratingChanges.userId, rank: ratingChanges.rank })
        .from(ratingChanges)
        .where(eq(ratingChanges.eventId, event.id));
      const { rows } = await eventStandings(tx, event);
      const now = new Map(rows.map((r) => [r.userId, r.rank]));
      const same =
        stored.length === rows.length && stored.every((s) => now.get(s.userId) === s.rank);
      if (!same) {
        from = i;
        break;
      }
    }
    if (from < 0) return 0;
    const touched = new Set<string>();
    const redo = rated.slice(from);
    const old = await tx
      .select({ userId: ratingChanges.userId })
      .from(ratingChanges)
      .where(
        inArray(
          ratingChanges.eventId,
          redo.map((e) => e.id),
        ),
      );
    old.forEach((o) => touched.add(o.userId));
    await tx.delete(ratingChanges).where(
      inArray(
        ratingChanges.eventId,
        redo.map((e) => e.id),
      ),
    );
    for (const event of redo) {
      const changes = await changesFor(tx, event);
      changes.forEach((c) => touched.add(c.userId));
      await writeChanges(tx, event.id, changes);
    }
    await syncUserRatings(tx, [...touched]);
    return redo.length;
  });
}

const RANKING_PAGE = 50;

/** Global ranking among rated people; equal ratings share a rank (RANK-3). */
export async function rankings(db: Database, page: number) {
  const visible = and(isNotNull(users.rating), isNull(users.deletedAt), isNull(users.bannedAt));
  const [total] = await db.select({ n: count() }).from(users).where(visible);
  const rows = await db
    .select({
      username: users.username,
      rating: users.rating,
      rank: sql<number>`(rank() OVER (ORDER BY ${users.rating} DESC))::int`,
      contests: sql<number>`(SELECT count(*)::int FROM ${ratingChanges} WHERE ${ratingChanges.userId} = ${users.id})`,
    })
    .from(users)
    .where(visible)
    .orderBy(desc(users.rating), asc(users.username))
    .limit(RANKING_PAGE)
    .offset((page - 1) * RANKING_PAGE);
  return {
    items: rows.map((r) => ({
      rank: r.rank,
      username: r.username,
      rating: r.rating!,
      stars: starsFor(r.rating)!,
      contests: r.contests,
    })),
    total: total!.n,
    page,
    pageSize: RANKING_PAGE,
  };
}

/** One person's rating after each weekly contest, oldest first. */
export async function ratingHistory(db: Database, username: string) {
  const [user] = await db
    .select({ id: users.id, rating: users.rating })
    .from(users)
    .where(and(eq(users.username, username), isNull(users.deletedAt)));
  if (!user) throw new AppError('NOT_FOUND', "This person doesn't exist.");
  const rows = await db
    .select({
      slug: events.slug,
      title: events.title,
      endsAt: events.endsAt,
      rank: ratingChanges.rank,
      before: ratingChanges.before,
      after: ratingChanges.after,
    })
    .from(ratingChanges)
    .innerJoin(events, eq(events.id, ratingChanges.eventId))
    .where(eq(ratingChanges.userId, user.id))
    .orderBy(asc(events.endsAt));
  let rank: number | null = null;
  if (user.rating !== null) {
    const [above] = await db
      .select({ n: count() })
      .from(users)
      .where(
        and(sql`${users.rating} > ${user.rating}`, isNull(users.deletedAt), isNull(users.bannedAt)),
      );
    rank = above!.n + 1;
  }
  return {
    rating: user.rating,
    stars: starsFor(user.rating),
    rank,
    history: rows.map((r) => ({ ...r, endsAt: r.endsAt.toISOString() })),
  };
}
