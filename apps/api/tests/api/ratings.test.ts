import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import {
  appliedRatingsSchema,
  contestListSchema,
  rankingsSchema,
  ratingHistorySchema,
} from '../../src/contracts/contests.js';
import { managedEventSchema } from '../../src/contracts/events.js';
import { publishedQuestionsSchema } from '../../src/contracts/contests.js';
import {
  attempts,
  eventQuestions,
  events,
  questions,
  questions as questionsTable,
  submissions,
  tests,
  users,
} from '../../src/db/schema/index.js';
import { replayRatings } from '../../src/modules/ratings/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const hour = 3_600_000;

describe('weekly contests, ratings and rankings (RANK-1 to RANK-3)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;
  let ip = 0;

  function call(method: 'get' | 'post' | 'patch' | 'put', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.51.100.${(++ip % 250) + 1}`);
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  async function person(role: 'USER' | 'ADMIN' = 'USER') {
    const tag = randomUUID().slice(0, 8);
    const res = await call('post', '/auth/register')
      .send({ username: `w${tag}`, email: `w${tag}@example.org`, password })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id, username } = userSchema.parse(res.body);
    if (role === 'ADMIN') await db.update(users).set({ role }).where(eq(users.id, id));
    return { id, username, cookie };
  }

  test('only admins run weekly contests, with no size limit (RANK-1)', async () => {
    const admin = await person('ADMIN');
    const someone = await person();
    const body = {
      title: 'Weekly 1',
      startsAt: new Date(Date.now() + hour).toISOString(),
      endsAt: new Date(Date.now() + 3 * hour).toISOString(),
    };
    expect(
      errorCode(
        await call('post', '/admin/weekly-contests', someone.cookie).send(body).expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    const draft = managedEventSchema.parse(
      (await call('post', '/admin/weekly-contests', admin.cookie).send(body).expect(201)).body,
    );
    expect(draft).toMatchObject({
      kind: 'WEEKLY',
      workspaceId: null,
      maxPeople: null,
      scoring: 'PENALTY',
    });
    const res = await call(
      'post',
      `/admin/weekly-contests/${draft.id}/publish`,
      admin.cookie,
    ).expect(409);
    expect(errorCode(res)).toBe('NOT_READY_TO_PUBLISH');
    // Club tools can't reach it.
    await call('get', `/workspaces/weekly/events/${draft.id}`, admin.cookie).expect(404);
  });

  /** A finished, published weekly contest with one question; returns the event. */
  async function finishedWeekly(endedAgoMs: number) {
    const author = await person('ADMIN');
    const [q] = await db
      .insert(questions)
      .values({
        type: 'CODING',
        authorId: author.id,
        title: `Weekly question ${randomUUID().slice(0, 6)}`,
        statement: 'Add.',
        status: 'DRAFT',
        signature: { name: 'add', params: [{ name: 'a', type: 'int' }], returns: 'int' },
      })
      .returning();
    const endsAt = new Date(Date.now() - endedAgoMs);
    const startsAt = new Date(endsAt.getTime() - 2 * hour);
    const [event] = await db
      .insert(events)
      .values({
        kind: 'WEEKLY',
        slug: `weekly-${randomUUID().slice(0, 8)}`,
        title: `Weekly ${endedAgoMs}`,
        status: 'PUBLISHED',
        scoring: 'PENALTY',
        startsAt,
        endsAt,
      })
      .returning();
    await db
      .insert(eventQuestions)
      .values({ eventId: event!.id, questionId: q!.id, position: 1, points: 1 });
    return { event: event!, questionId: q!.id, admin: author };
  }

  /** `who` accepted at `minute` after the start, or got it wrong. */
  async function result(
    event: { id: string; startsAt: Date },
    questionId: string,
    who: { id: string },
    minute: number,
    verdict: 'ACCEPTED' | 'WRONG_ANSWER' = 'ACCEPTED',
  ) {
    let [a] = await db.select().from(attempts).where(eq(attempts.userId, who.id));
    if (a?.eventId !== event.id)
      [a] = await db
        .insert(attempts)
        .values({ kind: 'CONTEST', userId: who.id, eventId: event.id })
        .returning();
    await db.insert(submissions).values({
      userId: who.id,
      questionId,
      attemptId: a!.id,
      purpose: 'CONTEST',
      mode: 'SUBMIT',
      language: 'PYTHON',
      code: 'x',
      idempotencyKey: randomUUID(),
      status: 'DONE',
      verdict,
      testsTotal: 1,
      revision: 1,
      receivedAt: new Date(event.startsAt.getTime() + minute * 60_000),
    });
  }

  test('three newcomers get +60, 0 and −60; ratings apply once; rankings and history follow', async () => {
    const { event, questionId, admin } = await finishedWeekly(60_000);
    const [p1, p2, p3] = [await person(), await person(), await person()];
    await result(event, questionId, p1, 5);
    await result(event, questionId, p2, 10);
    await result(event, questionId, p3, 20, 'WRONG_ANSWER');

    const applied = appliedRatingsSchema.parse(
      (
        await call('post', `/admin/weekly-contests/${event.id}/apply-ratings`, admin.cookie).expect(
          200,
        )
      ).body,
    );
    expect(applied.participants).toBe(3);
    const after = managedEventSchema.parse(
      (await call('get', `/admin/weekly-contests/${event.id}`, admin.cookie).expect(200)).body,
    );
    expect(after.ratingsAppliedAt).not.toBeNull();
    const again = await call(
      'post',
      `/admin/weekly-contests/${event.id}/apply-ratings`,
      admin.cookie,
    ).expect(409);
    expect(errorCode(again)).toBe('ALREADY_DECIDED');

    const ratings = await Promise.all(
      [p1, p2, p3].map(async (p) =>
        ratingHistorySchema.parse(
          (await call('get', `/users/${p.username}/ratings`).expect(200)).body,
        ),
      ),
    );
    expect(ratings.map((r) => r.rating)).toEqual([1260, 1200, 1140]);
    expect(ratings.map((r) => r.stars)).toEqual([1, 1, 1]);
    expect(ratings[0]!.history).toEqual([
      expect.objectContaining({ slug: event.slug, rank: 1, before: 1200, after: 1260 }),
    ]);

    const board = rankingsSchema.parse((await call('get', '/rankings').expect(200)).body);
    const mine = board.items.filter((r) => [p1, p2, p3].some((p) => p.username === r.username));
    expect(mine.map((r) => r.username)).toEqual([p1.username, p2.username, p3.username]);
    expect(mine[0]!.rank).toBeLessThan(mine[1]!.rank);

    // Unrated people have no rating.
    const fresh = await person();
    expect(
      ratingHistorySchema.parse(
        (await call('get', `/users/${fresh.username}/ratings`).expect(200)).body,
      ),
    ).toMatchObject({ rating: null, stars: null, rank: null, history: [] });
  });

  test('a running contest can’t be rated, and contests are rated in order', async () => {
    const older = await finishedWeekly(3 * hour);
    const newer = await finishedWeekly(hour);
    const a = await person();
    const b = await person();
    await result(older.event, older.questionId, a, 3);
    await result(older.event, older.questionId, b, 4);
    await result(newer.event, newer.questionId, a, 3);
    await result(newer.event, newer.questionId, b, 4);
    const res = await call(
      'post',
      `/admin/weekly-contests/${newer.event.id}/apply-ratings`,
      newer.admin.cookie,
    ).expect(403);
    expect(errorCode(res)).toBe('NOT_ALLOWED');
    await call(
      'post',
      `/admin/weekly-contests/${older.event.id}/apply-ratings`,
      older.admin.cookie,
    ).expect(200);
    await call(
      'post',
      `/admin/weekly-contests/${newer.event.id}/apply-ratings`,
      newer.admin.cookie,
    ).expect(200);

    const running = await finishedWeekly(-hour);
    const r = await call(
      'post',
      `/admin/weekly-contests/${running.event.id}/apply-ratings`,
      running.admin.cookie,
    ).expect(409);
    expect(errorCode(r)).toBe('EVENT_NOT_STARTED');
  });

  test('after a rejudge changes ranks, that contest and later ones are recalculated', async () => {
    const first = await finishedWeekly(10 * hour);
    const second = await finishedWeekly(9 * hour);
    const a = await person();
    const b = await person();
    await result(first.event, first.questionId, a, 3);
    await result(first.event, first.questionId, b, 9);
    await result(second.event, second.questionId, a, 3);
    await result(second.event, second.questionId, b, 9);
    await call(
      'post',
      `/admin/weekly-contests/${first.event.id}/apply-ratings`,
      first.admin.cookie,
    ).expect(200);
    await call(
      'post',
      `/admin/weekly-contests/${second.event.id}/apply-ratings`,
      second.admin.cookie,
    ).expect(200);
    expect(await replayRatings(db)).toBe(0);
    const before = ratingHistorySchema.parse(
      (await call('get', `/users/${a.username}/ratings`).expect(200)).body,
    );
    expect(before.rating).toBeGreaterThan(1200);

    // A rejudge turns A's answer in the first contest wrong.
    const [attempt] = await db.select().from(attempts).where(eq(attempts.eventId, first.event.id));
    void attempt;
    await db
      .update(submissions)
      .set({ verdict: 'WRONG_ANSWER' })
      .where(eq(submissions.userId, a.id));
    expect(await replayRatings(db)).toBeGreaterThanOrEqual(1);
    const after = ratingHistorySchema.parse(
      (await call('get', `/users/${a.username}/ratings`).expect(200)).body,
    );
    expect(after.history[0]).toMatchObject({ rank: 2, before: 1200 });
    expect(after.rating).toBeLessThan(before.rating!);
    expect(await replayRatings(db)).toBe(0);
  });

  test('weekly contests are listed publicly as rated', async () => {
    const { event } = await finishedWeekly(hour);
    const list = contestListSchema.parse(
      (await call('get', '/contests?kind=WEEKLY&phase=ENDED').expect(200)).body,
    );
    expect(list.contests.find((c) => c.slug === event.slug)).toMatchObject({
      kind: 'WEEKLY',
      host: null,
      placesLeft: null,
    });
  });

  test('AC-RANK-3.3: someone registered who never submits keeps no rating', async () => {
    const { event, questionId, admin } = await finishedWeekly(2 * hour + 30 * 60_000);
    const [a, b, idle] = [await person(), await person(), await person()];
    await result(event, questionId, a, 3);
    await result(event, questionId, b, 9);
    await db.insert(attempts).values({ kind: 'CONTEST', userId: idle.id, eventId: event.id });
    const applied = appliedRatingsSchema.parse(
      (
        await call('post', `/admin/weekly-contests/${event.id}/apply-ratings`, admin.cookie).expect(
          200,
        )
      ).body,
    );
    expect(applied.participants).toBe(2);
    expect(
      ratingHistorySchema.parse(
        (await call('get', `/users/${idle.username}/ratings`).expect(200)).body,
      ).rating,
    ).toBeNull();
  });

  /** Brings a weekly question up to the platform's rules, with an accepted reference. */
  async function makeComplete(questionId: string, authorId: string) {
    await db
      .update(questionsTable)
      .set({
        statement: 'Return a, unchanged, for every input given.',
        difficulty: 'EASY',
        topics: ['math'],
      })
      .where(eq(questionsTable.id, questionId));
    await db.insert(tests).values([
      { questionId, position: 1, isSample: true, args: [1], expected: 1 },
      { questionId, position: 2, isSample: false, args: [2], expected: 2 },
      { questionId, position: 3, isSample: false, args: [3], expected: 3 },
    ]);
    const [q] = await db.select().from(questionsTable).where(eq(questionsTable.id, questionId));
    await db.insert(submissions).values({
      userId: authorId,
      questionId,
      purpose: 'REFERENCE',
      mode: 'SUBMIT',
      language: 'PYTHON',
      code: 'def add(a):\n    return a\n',
      idempotencyKey: randomUUID(),
      status: 'DONE',
      verdict: 'ACCEPTED',
      testsTotal: 3,
      testsPassed: 3,
      revision: q!.revision,
    });
  }

  test('AC-RANK-4.1: questions reach the global list only after the end', async () => {
    const running = await finishedWeekly(-hour);
    await makeComplete(running.questionId, running.admin.id);
    const early = await call(
      'post',
      `/admin/weekly-contests/${running.event.id}/publish-questions`,
      running.admin.cookie,
    ).expect(403);
    expect(errorCode(early)).toBe('NOT_ALLOWED');
    // Nor one by one through the question tools.
    const single = await call(
      'post',
      `/admin/questions/${running.questionId}/publish`,
      running.admin.cookie,
    )
      .send({ reason: 'Too early' })
      .expect(403);
    expect(errorCode(single)).toBe('NOT_ALLOWED');

    const ended = await finishedWeekly(hour);
    await makeComplete(ended.questionId, ended.admin.id);
    const done = publishedQuestionsSchema.parse(
      (
        await call(
          'post',
          `/admin/weekly-contests/${ended.event.id}/publish-questions`,
          ended.admin.cookie,
        ).expect(200)
      ).body,
    );
    expect(done.published).toHaveLength(1);
    const [q] = await db
      .select()
      .from(questionsTable)
      .where(eq(questionsTable.id, ended.questionId));
    expect(q).toMatchObject({ status: 'PUBLISHED' });
    await call('get', `/questions/${q!.slug}`).expect(200);
    const again = publishedQuestionsSchema.parse(
      (
        await call(
          'post',
          `/admin/weekly-contests/${ended.event.id}/publish-questions`,
          ended.admin.cookie,
        ).expect(200)
      ).body,
    );
    expect(again).toEqual({
      published: [],
      skipped: [{ title: q!.title, reason: 'Already published' }],
    });

    // An incomplete question is reported, not published.
    const bare = await finishedWeekly(hour);
    const partial = publishedQuestionsSchema.parse(
      (
        await call(
          'post',
          `/admin/weekly-contests/${bare.event.id}/publish-questions`,
          bare.admin.cookie,
        ).expect(200)
      ).body,
    );
    expect(partial.published).toEqual([]);
    expect(partial.skipped[0]!.reason).toMatch(/^Still needed/);
  });
});
