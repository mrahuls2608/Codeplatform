import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { authoredQuestionSchema } from '../../src/contracts/authoring.js';
import { userSchema } from '../../src/contracts/auth.js';
import {
  contestDetailSchema,
  contestListSchema,
  contestQuestionListSchema,
  contestQuestionSchema,
  eventResultsSchema,
  leaderboardSchema,
  registrationSchema,
} from '../../src/contracts/contests.js';
import { managedEventSchema } from '../../src/contracts/events.js';
import { workspaces } from '../../src/db/schema/index.js';
import { workspaceSchema } from '../../src/contracts/workspaces.js';
import { events, submissions, userEmails, users } from '../../src/db/schema/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const hour = 60 * 60 * 1000;

describe('registration, places and opening (CON-7, CON-8, BILL-3)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;

  let ipCounter = 0;
  const nextIp = () => `203.0.113.${(++ipCounter % 250) + 1}`;

  function call(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    cookie?: string,
  ) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  async function person(email: string) {
    const tag = randomUUID().slice(0, 8);
    const res = await call('post', '/auth/register')
      .send({ username: `e${tag}`, email, password })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    return { id, cookie, email };
  }

  async function account(type: 'CONTEST' | 'COMPANY' = 'CONTEST') {
    const owner = await person(`o@e${randomUUID().slice(0, 8)}.in`);
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type, name: 'Club', email: owner.email })
          .expect(201)
      ).body,
    );
    return { owner, ws };
  }

  /** A complete coding question of the account, with an accepted reference. */
  async function readyQuestion(ws: string, owner: { id: string; cookie: string }) {
    const q = authoredQuestionSchema.parse(
      (
        await call('post', '/authoring/questions', owner.cookie)
          .send({ type: 'CODING', title: 'Add', workspaceId: ws })
          .expect(201)
      ).body,
    );
    expect(q).toMatchObject({ status: 'PRIVATE', workspaceId: ws });
    await call('patch', `/authoring/questions/${q.id}`, owner.cookie)
      .send({
        statement: 'Add a and b.',
        signature: {
          name: 'add',
          params: [
            { name: 'a', type: 'int' },
            { name: 'b', type: 'int' },
          ],
          returns: 'long',
        },
      })
      .expect(200);
    for (const [isSample, args, expected] of [
      [true, [1, 2], '3'],
      [false, [5, 5], '10'],
    ] as const) {
      await call('post', `/authoring/questions/${q.id}/tests`, owner.cookie)
        .send({ isSample, args, expected })
        .expect(201);
    }
    const now = authoredQuestionSchema.parse(
      (await call('get', `/authoring/questions/${q.id}`, owner.cookie).expect(200)).body,
    );
    await db.insert(submissions).values({
      userId: owner.id,
      questionId: q.id,
      purpose: 'REFERENCE',
      mode: 'SUBMIT',
      language: 'PYTHON',
      code: 'def add(a, b):\n    return a + b\n',
      idempotencyKey: randomUUID(),
      status: 'DONE',
      verdict: 'ACCEPTED',
      testsTotal: 2,
      testsPassed: 2,
      revision: now.revision,
    });
    return q.id;
  }

  const future = (fromNowMs: number) => new Date(Date.now() + fromNowMs).toISOString();

  async function draft(ws: string, cookie: string, extra: object = {}) {
    return managedEventSchema.parse(
      (
        await call('post', `/workspaces/${ws}/events`, cookie)
          .send({
            title: 'Friday Sprint',
            startsAt: future(hour),
            endsAt: future(3 * hour),
            ...extra,
          })
          .expect(201)
      ).body,
    );
  }

  async function readyEvent(ws: string, owner: { id: string; cookie: string }) {
    const e = await draft(ws, owner.cookie);
    const q = await readyQuestion(ws, owner);
    await call('put', `/workspaces/${ws}/events/${e.id}/questions`, owner.cookie)
      .send([{ questionId: q, points: 100 }])
      .expect(200);
    return e;
  }

  /** A published contest with one question; returns its slug and id. */
  async function published(extra: object = {}) {
    const { owner, ws } = await account();
    const e = await readyEvent(ws.id, owner);
    if (Object.keys(extra).length > 0)
      await call('patch', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie)
        .send(extra)
        .expect(200);
    await call('post', `/workspaces/${ws.id}/events/${e.id}/publish`, owner.cookie).expect(200);
    return { owner, ws, slug: e.slug, id: e.id };
  }

  /** Moves the contest so it started `ago` ms ago. */
  async function startNow(id: string, ago = 60_000) {
    await db
      .update(events)
      .set({ startsAt: new Date(Date.now() - ago), endsAt: new Date(Date.now() + hour) })
      .where(eq(events.id, id));
  }

  const detail = async (slug: string, cookie?: string) =>
    contestDetailSchema.parse((await call('get', `/contests/${slug}`, cookie).expect(200)).body);

  test('a published contest is listed and has a public page with a server clock', async () => {
    const { slug } = await published();
    const list = contestListSchema.parse(
      (await call('get', '/contests?phase=UPCOMING').expect(200)).body,
    );
    const found = list.contests.find((c) => c.slug === slug);
    expect(found).toMatchObject({
      kind: 'CLUB',
      host: 'Club',
      phase: 'UPCOMING',
      placesLeft: 30,
      questionCount: 1,
    });
    const page = await detail(slug);
    expect(page.registration).toBeNull();
    expect(Math.abs(Date.parse(page.serverTime) - Date.now())).toBeLessThan(5_000);
    expect(page.organizer).toBe(false);
  });

  test('drafts and hiring tests are not public', async () => {
    const { owner, ws } = await account();
    const e = await draft(ws.id, owner.cookie);
    expect(errorCode(await call('get', `/contests/${e.slug}`).expect(404))).toBe('NOT_FOUND');
    const company = await account('COMPANY');
    const h = await draft(company.ws.id, company.owner.cookie);
    expect(errorCode(await call('get', `/contests/${h.slug}`).expect(404))).toBe('NOT_FOUND');
  });

  test('register, repeat it, see the place taken, then withdraw before the start', async () => {
    const { slug } = await published();
    const p = await person(`p@x${randomUUID().slice(0, 6)}.in`);
    const first = registrationSchema.parse(
      (await call('post', `/contests/${slug}/registration`, p.cookie).expect(200)).body,
    );
    const again = registrationSchema.parse(
      (await call('post', `/contests/${slug}/registration`, p.cookie).expect(200)).body,
    );
    expect(again.attemptId).toBe(first.attemptId);
    const page = await detail(slug, p.cookie);
    expect(page).toMatchObject({ registered: 1, placesLeft: 29 });
    expect(page.registration?.attemptId).toBe(first.attemptId);

    await call('delete', `/contests/${slug}/registration`, p.cookie).expect(204);
    expect(await detail(slug, p.cookie)).toMatchObject({ registered: 0, registration: null });
  });

  test('the people running it can’t enter (AC-CON-7.2)', async () => {
    const { slug, owner } = await published();
    expect((await detail(slug, owner.cookie)).organizer).toBe(true);
    const res = await call('post', `/contests/${slug}/registration`, owner.cookie).expect(403);
    expect(errorCode(res)).toBe('CANNOT_COMPETE');
  });

  test('a full contest refuses new people but keeps those in (BILL-3)', async () => {
    const { slug } = await published({ maxPeople: 2 });
    const people = await Promise.all(
      [1, 2, 3].map((n) => person(`f${n}@y${randomUUID().slice(0, 6)}.in`)),
    );
    const results = await Promise.all(
      people.map((p) => call('post', `/contests/${slug}/registration`, p.cookie)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 409]);
    expect(errorCode(results.find((r) => r.status === 409)!)).toBe('EVENT_FULL');
    expect(await detail(slug)).toMatchObject({ registered: 2, placesLeft: 0 });
  });

  test('questions stay hidden until the start, then open to registered people (CON-8)', async () => {
    const { slug, id } = await published();
    const p = await person(`q@z${randomUUID().slice(0, 6)}.in`);
    const outsider = await person(`o@z${randomUUID().slice(0, 6)}.in`);
    await call('post', `/contests/${slug}/registration`, p.cookie).expect(200);
    expect(errorCode(await call('get', `/contests/${slug}/questions`, p.cookie).expect(409))).toBe(
      'EVENT_NOT_STARTED',
    );
    expect(
      errorCode(await call('get', `/contests/${slug}/questions/1`, p.cookie).expect(409)),
    ).toBe('EVENT_NOT_STARTED');

    await startNow(id);
    const list = contestQuestionListSchema.parse(
      (await call('get', `/contests/${slug}/questions`, p.cookie).expect(200)).body,
    );
    expect(list.questions).toEqual([{ position: 1, title: 'Add', points: 100 }]);
    const q = contestQuestionSchema.parse(
      (await call('get', `/contests/${slug}/questions/1`, p.cookie).expect(200)).body,
    );
    expect(q).toMatchObject({ position: 1, points: 100, statement: 'Add a and b.' });
    expect(q.samples).toHaveLength(1);
    expect(q.starterCode.PYTHON).toContain('def add');
    await call('get', `/contests/${slug}/questions/2`, p.cookie).expect(404);

    expect(
      errorCode(await call('get', `/contests/${slug}/questions`, outsider.cookie).expect(403)),
    ).toBe('NOT_REGISTERED');
  });

  test('withdrawing after the start is refused; registering stays open until the end', async () => {
    const { slug, id } = await published();
    const early = await person(`e@w${randomUUID().slice(0, 6)}.in`);
    await call('post', `/contests/${slug}/registration`, early.cookie).expect(200);
    await startNow(id);
    expect(
      errorCode(await call('delete', `/contests/${slug}/registration`, early.cookie).expect(409)),
    ).toBe('EVENT_LOCKED');
    const late = await person(`l@w${randomUUID().slice(0, 6)}.in`);
    await call('post', `/contests/${slug}/registration`, late.cookie).expect(200);
    const running = contestListSchema.parse(
      (await call('get', '/contests?phase=RUNNING').expect(200)).body,
    );
    expect(running.contests.some((c) => c.slug === slug)).toBe(true);

    await db
      .update(events)
      .set({ startsAt: new Date(Date.now() - 2 * hour), endsAt: new Date(Date.now() - 1000) })
      .where(eq(events.id, id));
    const after = await person(`a@w${randomUUID().slice(0, 6)}.in`);
    expect(
      errorCode(await call('post', `/contests/${slug}/registration`, after.cookie).expect(409)),
    ).toBe('EVENT_ENDED');
    expect((await detail(slug)).phase).toBe('ENDED');
  });

  test('guests must sign in to register', async () => {
    const { slug } = await published();
    expect(errorCode(await call('post', `/contests/${slug}/registration`).expect(401))).toBe(
      'NOT_SIGNED_IN',
    );
  });
  describe('Submits and the leaderboard (CON-9, CON-10)', () => {
    async function entrant(slug: string) {
      const p = await person(`s@v${randomUUID().slice(0, 6)}.in`);
      const reg = registrationSchema.parse(
        (await call('post', `/contests/${slug}/registration`, p.cookie).expect(200)).body,
      );
      const [u] = await db
        .select({ username: users.username })
        .from(users)
        .where(eq(users.id, p.id));
      return { ...p, attemptId: reg.attemptId, username: u!.username };
    }

    const submit = (cookie: string, attemptId: string, questionId: string, mode = 'SUBMIT') =>
      call('post', '/submissions', cookie).set('Idempotency-Key', randomUUID()).send({
        questionId,
        attemptId,
        mode,
        language: 'PYTHON',
        code: 'def add(a, b):\n    return a + b\n',
      });

    /** Gives a Submit its verdict and the time the server got it. */
    async function judge(id: string, verdict: 'ACCEPTED' | 'WRONG_ANSWER', receivedAt: Date) {
      await db
        .update(submissions)
        .set({ status: 'DONE', verdict, receivedAt, judgedAt: new Date() })
        .where(eq(submissions.id, id));
    }

    const board = async (slug: string, cookie?: string) =>
      leaderboardSchema.parse(
        (await call('get', `/contests/${slug}/leaderboard`, cookie).expect(200)).body,
      );

    test('Submits are refused before the start and after the end (CON-9)', async () => {
      const { slug, id } = await published();
      const p = await entrant(slug);
      await startNow(id);
      const q = contestQuestionSchema.parse(
        (await call('get', `/contests/${slug}/questions/1`, p.cookie).expect(200)).body,
      );
      await db
        .update(events)
        .set({ startsAt: new Date(Date.now() + hour), endsAt: new Date(Date.now() + 2 * hour) })
        .where(eq(events.id, id));
      expect(errorCode(await submit(p.cookie, p.attemptId, q.questionId).expect(409))).toBe(
        'EVENT_NOT_STARTED',
      );
      expect(errorCode(await call('get', `/contests/${slug}/leaderboard`).expect(409))).toBe(
        'EVENT_NOT_STARTED',
      );
      await db
        .update(events)
        .set({ startsAt: new Date(Date.now() - 2 * hour), endsAt: new Date(Date.now() - 1) })
        .where(eq(events.id, id));
      expect(errorCode(await submit(p.cookie, p.attemptId, q.questionId).expect(409))).toBe(
        'EVENT_ENDED',
      );
    });

    test('a Submit outside the contest’s questions, or on someone else’s entry, is refused', async () => {
      const { slug, id } = await published();
      const other = await published();
      const p = await entrant(slug);
      const stranger = await person(`x@v${randomUUID().slice(0, 6)}.in`);
      await startNow(id);
      await startNow(other.id);
      const rival = await entrant(other.slug);
      const theirs = contestQuestionSchema.parse(
        (await call('get', `/contests/${other.slug}/questions/1`, rival.cookie).expect(200)).body,
      );
      await submit(p.cookie, p.attemptId, theirs.questionId).expect(404);
      await submit(stranger.cookie, p.attemptId, theirs.questionId).expect(404);
    });

    test('the leaderboard is provisional during the contest and final once all is judged', async () => {
      const { slug, id } = await published();
      const a = await entrant(slug);
      const b = await entrant(slug);
      await entrant(slug); // registered but never submits: not on the board
      await startNow(id, 30 * 60_000);
      const q = contestQuestionSchema.parse(
        (await call('get', `/contests/${slug}/questions/1`, a.cookie).expect(200)).body,
      );
      const start = (await db.select().from(events).where(eq(events.id, id)))[0]!.startsAt;
      const after = (min: number) => new Date(start.getTime() + min * 60_000);

      const aWrong = (await submit(a.cookie, a.attemptId, q.questionId).expect(201)).body as {
        id: string;
      };
      const aRight = (await submit(a.cookie, a.attemptId, q.questionId).expect(201)).body as {
        id: string;
      };
      const bRight = (await submit(b.cookie, b.attemptId, q.questionId).expect(201)).body as {
        id: string;
      };
      // A Run never counts.
      await submit(b.cookie, b.attemptId, q.questionId, 'RUN').expect(201);

      let live = await board(slug, a.cookie);
      expect(live).toMatchObject({ state: 'PROVISIONAL', pending: 3, total: 2 });

      await judge(aWrong.id, 'WRONG_ANSWER', after(2));
      await judge(aRight.id, 'ACCEPTED', after(10));
      await judge(bRight.id, 'ACCEPTED', after(5));
      live = await board(slug, a.cookie);
      expect(live.pending).toBe(0);
      expect(live.state).toBe('PROVISIONAL');
      expect(live.items.map((r) => [r.rank, r.username, r.points, r.lastSolvedSeconds])).toEqual([
        [1, b.username, 100, 300],
        [2, a.username, 100, 600],
      ]);
      expect(live.me).toMatchObject({ username: a.username, rank: 2 });
      expect(live.items[1]!.questions[0]).toMatchObject({ wrongAttempts: 1, solvedSeconds: 600 });

      await db
        .update(events)
        .set({ endsAt: new Date(Date.now() - 1) })
        .where(eq(events.id, id));
      expect((await board(slug)).state).toBe('FINAL');
      expect((await board(slug)).me).toBeNull();
    });

    test('solved and penalty ranks by solved, then minutes plus 20 per wrong attempt', async () => {
      const { slug, id } = await published({ scoring: 'PENALTY' });
      const a = await entrant(slug);
      const b = await entrant(slug);
      await startNow(id, 30 * 60_000);
      const q = contestQuestionSchema.parse(
        (await call('get', `/contests/${slug}/questions/1`, a.cookie).expect(200)).body,
      );
      expect(q.points).toBe(1);
      const start = (await db.select().from(events).where(eq(events.id, id)))[0]!.startsAt;
      const after = (min: number) => new Date(start.getTime() + min * 60_000);
      const ids = async (cookie: string, attemptId: string) =>
        ((await submit(cookie, attemptId, q.questionId).expect(201)).body as { id: string }).id;
      const aw = await ids(a.cookie, a.attemptId);
      const ar = await ids(a.cookie, a.attemptId);
      const br = await ids(b.cookie, b.attemptId);
      await judge(aw, 'WRONG_ANSWER', after(1));
      await judge(ar, 'ACCEPTED', after(3));
      await judge(br, 'ACCEPTED', after(15));
      const result = await board(slug);
      expect(result.scoring).toBe('PENALTY');
      expect(result.items.map((r) => [r.username, r.solved, r.penalty])).toEqual([
        [b.username, 1, 15],
        [a.username, 1, 23],
      ]);
    });
  });
  describe('extend, cancel and results (CON-5, CON-6, CON-11)', () => {
    const wsCall = (method: 'get' | 'post', ws: string, id: string, what: string, cookie: string) =>
      call(method, `/workspaces/${ws}/events/${id}/${what}`, cookie);

    test('the end can only move later, and not past seven days', async () => {
      const { owner, ws, id } = await published();
      const current = managedEventSchema.parse(
        (await call('get', `/workspaces/${ws.id}/events/${id}`, owner.cookie).expect(200)).body,
      );
      const earlier = new Date(Date.parse(current.endsAt) - 60_000).toISOString();
      const res = await wsCall('post', ws.id, id, 'extend', owner.cookie)
        .send({ endsAt: earlier })
        .expect(400);
      expect(errorCode(res)).toBe('VALIDATION_FAILED');
      const later = new Date(Date.parse(current.endsAt) + hour).toISOString();
      const extended = managedEventSchema.parse(
        (
          await wsCall('post', ws.id, id, 'extend', owner.cookie)
            .send({ endsAt: later })
            .expect(200)
        ).body,
      );
      expect(extended.endsAt).toBe(later);
      const tooFar = new Date(Date.parse(current.startsAt) + 8 * 24 * hour).toISOString();
      await wsCall('post', ws.id, id, 'extend', owner.cookie).send({ endsAt: tooFar }).expect(400);

      // Still allowed while running (CON-5).
      await startNow(id);
      await wsCall('post', ws.id, id, 'extend', owner.cookie)
        .send({ endsAt: new Date(Date.now() + 3 * hour).toISOString() })
        .expect(200);
    });

    test('cancelling before the start releases places and gives the free event back', async () => {
      const { owner, ws, id, slug } = await published();
      const before = await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200);
      expect((before.body as { freeEventsLeft: number }).freeEventsLeft).toBe(2);
      const p = await person(`c@u${randomUUID().slice(0, 6)}.in`);
      await call('post', `/contests/${slug}/registration`, p.cookie).expect(200);

      const cancelled = managedEventSchema.parse(
        (await wsCall('post', ws.id, id, 'cancel', owner.cookie).expect(200)).body,
      );
      expect(cancelled).toMatchObject({ status: 'CANCELLED', usedFreeEvent: false, registered: 0 });
      const [w] = await db.select().from(workspaces).where(eq(workspaces.id, ws.id));
      expect(w!.freeEventsUsed).toBe(0);
      expect((await detail(slug)).cancelled).toBe(true);
      expect(
        errorCode(await call('post', `/contests/${slug}/registration`, p.cookie).expect(409)),
      ).toBe('EVENT_ENDED');
      expect(errorCode(await wsCall('post', ws.id, id, 'cancel', owner.cookie).expect(409))).toBe(
        'EVENT_LOCKED',
      );
    });

    test('a started contest can’t be cancelled', async () => {
      const { owner, ws, id } = await published();
      await startNow(id);
      expect(errorCode(await wsCall('post', ws.id, id, 'cancel', owner.cookie).expect(409))).toBe(
        'EVENT_LOCKED',
      );
    });

    test('results and CSV list every contestant, safe to open in a spreadsheet', async () => {
      const { owner, ws, id, slug } = await published();
      const p = await person(`r@u${randomUUID().slice(0, 6)}.in`);
      const reg = registrationSchema.parse(
        (await call('post', `/contests/${slug}/registration`, p.cookie).expect(200)).body,
      );
      expect(errorCode(await wsCall('get', ws.id, id, 'results', owner.cookie).expect(409))).toBe(
        'EVENT_NOT_STARTED',
      );
      await startNow(id, 10 * 60_000);
      const q = contestQuestionSchema.parse(
        (await call('get', `/contests/${slug}/questions/1`, p.cookie).expect(200)).body,
      );
      const made = (
        await call('post', '/submissions', p.cookie)
          .set('Idempotency-Key', randomUUID())
          .send({
            questionId: q.questionId,
            attemptId: reg.attemptId,
            mode: 'SUBMIT',
            language: 'PYTHON',
            code: 'x = 1\n',
          })
          .expect(201)
      ).body as { id: string };
      const start = (await db.select().from(events).where(eq(events.id, id)))[0]!.startsAt;
      await db
        .update(submissions)
        .set({
          status: 'DONE',
          verdict: 'ACCEPTED',
          receivedAt: new Date(start.getTime() + 125_000),
        })
        .where(eq(submissions.id, made.id));

      const results = eventResultsSchema.parse(
        (await wsCall('get', ws.id, id, 'results', owner.cookie).expect(200)).body,
      );
      expect(results.total).toBe(1);
      const [u] = await db
        .select({ username: users.username })
        .from(users)
        .where(eq(users.id, p.id));
      expect(results.items[0]).toMatchObject({ rank: 1, username: u!.username, points: 100 });

      const csv = await wsCall('get', ws.id, id, 'results.csv', owner.cookie).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.headers['content-disposition']).toContain('attachment');
      expect(csv.text.split('\r\n')).toEqual([
        'rank,username,points,time_seconds,q1_solved_seconds,q1_wrong',
        `1,${u!.username},100,125,125,0`,
        '',
      ]);

      // Outsiders and contestants can't read them.
      await wsCall('get', ws.id, id, 'results', p.cookie).expect(404);
    });
  });
});
