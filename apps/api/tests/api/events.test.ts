import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { authoredQuestionSchema } from '../../src/contracts/authoring.js';
import { userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import {
  managedEventListSchema,
  managedEventSchema,
  quoteSchema,
} from '../../src/contracts/events.js';
import { workspaceSchema } from '../../src/contracts/workspaces.js';
import {
  auditLog,
  events,
  prices,
  questions,
  submissions,
  tests,
  userEmails,
  workspaceMembers,
  workspaces,
} from '../../src/db/schema/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const hour = 60 * 60 * 1000;

describe('contest drafts, checks and the free allowance (CON-1–4, BILL-1)', () => {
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

  const publish = (ws: string, id: string, cookie: string) =>
    call('post', `/workspaces/${ws}/events/${id}/publish`, cookie);

  test('CON-1: a contest account creates, edits, lists and deletes a draft', async () => {
    const { owner, ws } = await account();
    const e = await draft(ws.id, owner.cookie);
    expect(e).toMatchObject({ kind: 'CLUB', status: 'DRAFT', scoring: 'POINTS', maxPeople: 30 });
    const edited = managedEventSchema.parse(
      (
        await call('patch', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie)
          .send({ title: 'Saturday Sprint', scoring: 'PENALTY' })
          .expect(200)
      ).body,
    );
    expect(edited).toMatchObject({ title: 'Saturday Sprint', scoring: 'PENALTY' });
    const list = managedEventListSchema.parse(
      (await call('get', `/workspaces/${ws.id}/events`, owner.cookie).expect(200)).body,
    );
    expect(list.events.map((x) => x.id)).toEqual([e.id]);
    await call('delete', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(204);
    await call('get', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(404);
  });

  test('a company account makes hiring tests', async () => {
    const { owner, ws } = await account('COMPANY');
    const e = await draft(ws.id, owner.cookie, { durationMinutes: 45 });
    expect(e).toMatchObject({ kind: 'HIRING', scoring: null, durationMinutes: 45 });
  });

  test('AC-CON-1.1: anyone outside the account gets 404 for its draft', async () => {
    const { owner, ws } = await account();
    const e = await draft(ws.id, owner.cookie);
    const stranger = await person(`s${randomUUID().slice(0, 6)}@example.com`);
    await call('get', `/workspaces/${ws.id}/events/${e.id}`, stranger.cookie).expect(404);
    await call('get', `/workspaces/${ws.id}/events`, stranger.cookie).expect(404);
    // Under another account's ID it doesn't exist either.
    const other = await account();
    await call('get', `/workspaces/${other.ws.id}/events/${e.id}`, other.owner.cookie).expect(404);
  });

  test("AC-CON-2.1: another account's question ID is a 404, as is reading it", async () => {
    const a = await account();
    const b = await account();
    const theirs = await readyQuestion(b.ws.id, b.owner);
    const e = await draft(a.ws.id, a.owner.cookie);
    await call('put', `/workspaces/${a.ws.id}/events/${e.id}/questions`, a.owner.cookie)
      .send([{ questionId: theirs, points: 100 }])
      .expect(404);
    await call('get', `/authoring/questions/${theirs}`, a.owner.cookie).expect(404);
    await call('get', `/authoring/questions?workspaceId=${b.ws.id}`, a.owner.cookie).expect(404);
  });

  test('viewers read but cannot change', async () => {
    const { owner, ws } = await account('COMPANY');
    const e = await draft(ws.id, owner.cookie, { durationMinutes: 30 });
    const viewer = await person(`v${randomUUID().slice(0, 6)}@example.com`);
    await db
      .insert(workspaceMembers)
      .values({ workspaceId: ws.id, userId: viewer.id, role: 'VIEWER' });
    await call('get', `/workspaces/${ws.id}/events/${e.id}`, viewer.cookie).expect(200);
    expect(
      errorCode(
        await call('patch', `/workspaces/${ws.id}/events/${e.id}`, viewer.cookie)
          .send({ title: 'Mine now' })
          .expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    await call('post', '/authoring/questions', viewer.cookie)
      .send({ type: 'MCQ', title: 'Which is fastest?', workspaceId: ws.id })
      .expect(403);
  });

  test('AC-CON-4.1: a failing check keeps it a draft and lists every failure', async () => {
    const { owner, ws } = await account();
    const e = await draft(ws.id, owner.cookie, {
      startsAt: future(-hour),
      endsAt: future(-hour + 5 * 60_000),
    });
    const failed = e.checklist.filter((c) => !c.ok).map((c) => c.key);
    expect(failed.sort()).toEqual(['duration', 'questions', 'start']);
    const res = await publish(ws.id, e.id, owner.cookie).expect(409);
    expect(errorCode(res)).toBe('NOT_READY_TO_PUBLISH');
    const message = errorBodySchema.parse(res.body).error.message;
    expect(message).toContain('Starts in the future');
    expect(message).toContain('At least 1 coding question');
    const after = managedEventSchema.parse(
      (await call('get', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(200)).body,
    );
    expect(after.status).toBe('DRAFT');
  });

  test('AC-CON-4.2: changing a test after the reference passed needs it accepted again', async () => {
    const { owner, ws } = await account();
    const e = await readyEvent(ws.id, owner);
    const qid = managedEventSchema.parse(
      (await call('get', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(200)).body,
    ).questions[0]!.questionId;
    await call('patch', `/authoring/questions/${qid}`, owner.cookie)
      .send({ timeLimitMs: 3000 })
      .expect(200);
    const after = managedEventSchema.parse(
      (await call('get', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(200)).body,
    );
    expect(after.questions[0]!.missing).toContain(
      'A reference solution accepted on the current tests',
    );
    expect(errorCode(await publish(ws.id, e.id, owner.cookie).expect(409))).toBe(
      'NOT_READY_TO_PUBLISH',
    );
  });

  test('solved and penalty makes every question worth one', async () => {
    const { owner, ws } = await account();
    const e = await draft(ws.id, owner.cookie, { scoring: 'PENALTY' });
    const q = await readyQuestion(ws.id, owner);
    const set = managedEventSchema.parse(
      (
        await call('put', `/workspaces/${ws.id}/events/${e.id}/questions`, owner.cookie)
          .send([{ questionId: q, points: 500 }])
          .expect(200)
      ).body,
    );
    expect(set.questions[0]!.points).toBe(1);
  });

  test('AC-BILL-1.1: three free events, then the fourth shows a price', async () => {
    const { owner, ws } = await account();
    for (let i = 0; i < 3; i++) {
      const e = await readyEvent(ws.id, owner);
      const quote = quoteSchema.parse(
        (await call('get', `/workspaces/${ws.id}/events/${e.id}/quote`, owner.cookie).expect(200))
          .body,
      );
      expect(quote).toMatchObject({ usesFreeEvent: true, totalPaise: 0 });
      const published = managedEventSchema.parse(
        (await publish(ws.id, e.id, owner.cookie).expect(200)).body,
      );
      expect(published).toMatchObject({ status: 'PUBLISHED', usedFreeEvent: true });
    }
    const fourth = await readyEvent(ws.id, owner);
    // No prices yet: paid events are off (BILL-4).
    expect(errorCode(await publish(ws.id, fourth.id, owner.cookie).expect(409))).toBe(
      'PAID_EVENTS_OFF',
    );
    await db
      .insert(prices)
      .values({
        workspaceType: 'CONTEST',
        basePaise: 99_900,
        extraQuestionPaise: 10_000,
        extraPersonPaise: 500,
      })
      .onConflictDoNothing();
    const quote = quoteSchema.parse(
      (
        await call('get', `/workspaces/${ws.id}/events/${fourth.id}/quote`, owner.cookie).expect(
          200,
        )
      ).body,
    );
    expect(quote).toMatchObject({
      usesFreeEvent: false,
      freeEventsLeft: 0,
      totalPaise: 99_900,
      payable: true,
    });
    expect(errorCode(await publish(ws.id, fourth.id, owner.cookie).expect(402))).toBe(
      'PAYMENT_REQUIRED',
    );
    const [row] = await db.select().from(workspaces).where(eq(workspaces.id, ws.id));
    expect(row!.freeEventsUsed).toBe(3);
  });

  test('AC-BILL-1.2: two publishes at once with one free event left: exactly one gets it', async () => {
    const { owner, ws } = await account();
    await db.update(workspaces).set({ freeEventsUsed: 2 }).where(eq(workspaces.id, ws.id));
    const [a, b] = [await readyEvent(ws.id, owner), await readyEvent(ws.id, owner)];
    const results = await Promise.all([
      publish(ws.id, a.id, owner.cookie),
      publish(ws.id, b.id, owner.cookie),
    ]);
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    // The other is charged instead: 402, or 409 while paid events are off.
    expect(statuses.find((s) => s !== 200)).toBeOneOf([402, 409]);
    const [row] = await db.select().from(workspaces).where(eq(workspaces.id, ws.id));
    expect(row!.freeEventsUsed).toBe(3);
  });

  test('an account waiting for approval cannot publish (AC-ACC-1.3)', async () => {
    const { owner, ws } = await account();
    const e = await readyEvent(ws.id, owner);
    await db.update(workspaces).set({ status: 'PENDING' }).where(eq(workspaces.id, ws.id));
    expect(errorCode(await publish(ws.id, e.id, owner.cookie).expect(403))).toBe('NOT_ALLOWED');
  });

  test('a published event is no longer a draft to edit or delete', async () => {
    const { owner, ws } = await account();
    const e = await readyEvent(ws.id, owner);
    await publish(ws.id, e.id, owner.cookie).expect(200);
    expect(
      errorCode(
        await call('delete', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(409),
      ),
    ).toBe('EVENT_LOCKED');
  });

  describe('REQ-3: proposing an account question after its event', () => {
    const proposeOf = (id: string, cookie: string) =>
      call('post', `/authoring/questions/${id}/propose`, cookie);

    async function usedInPublished() {
      const { owner, ws } = await account();
      const e = await readyEvent(ws.id, owner);
      await publish(ws.id, e.id, owner.cookie).expect(200);
      const questionId = managedEventSchema.parse(
        (await call('get', `/workspaces/${ws.id}/events/${e.id}`, owner.cookie).expect(200)).body,
      ).questions[0]!.questionId;
      return { owner, ws, e, questionId };
    }

    const endEvent = (id: string) =>
      db
        .update(events)
        .set({ startsAt: new Date(Date.now() - 3 * hour), endsAt: new Date(Date.now() - hour) })
        .where(eq(events.id, id));

    test('AC-REQ-3.1: refused before the event ends, and for unused questions', async () => {
      const { owner, ws, questionId } = await usedInPublished();
      const before = authoredQuestionSchema.parse(
        (await call('get', `/authoring/questions/${questionId}`, owner.cookie).expect(200)).body,
      );
      expect(before.canProposeCopy).toBe(false);
      expect(errorCode(await proposeOf(questionId, owner.cookie).expect(403))).toBe('NOT_ALLOWED');
      const unused = await readyQuestion(ws.id, owner);
      expect(errorCode(await proposeOf(unused, owner.cookie).expect(403))).toBe('NOT_ALLOWED');
      // Other people don't see it at all.
      const stranger = await person(`s@e${randomUUID().slice(0, 8)}.in`);
      await proposeOf(questionId, stranger.cookie).expect(404);
    });

    test('after the end, a copy goes to review; the account keeps its question', async () => {
      const { owner, e, questionId } = await usedInPublished();
      await endEvent(e.id);
      // Bring the account question up to the platform's rules first.
      await db
        .update(questions)
        .set({
          statement: 'Return the sum of a and b. Both fit in 32 bits.',
          difficulty: 'EASY',
          topics: ['math'],
        })
        .where(eq(questions.id, questionId));
      const copy = authoredQuestionSchema.parse(
        (await proposeOf(questionId, owner.cookie).expect(200)).body,
      );
      expect(copy.id).not.toBe(questionId);
      expect(copy).toMatchObject({ workspaceId: null, title: 'Add' });
      // One hidden test is enough for an account, not for the platform.
      expect(copy.status).toBe('DRAFT');
      expect(copy.missing).toEqual(['At least two hidden tests']);
      expect(copy.tests).toHaveLength(2);
      const original = authoredQuestionSchema.parse(
        (await call('get', `/authoring/questions/${questionId}`, owner.cookie).expect(200)).body,
      );
      expect(original.status).toBe('PRIVATE');
      expect(original.canProposeCopy).toBe(true);
      expect(copy.canProposeCopy).toBe(false);
      expect(original.workspaceId).not.toBeNull();
      const [entry] = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'question.propose-copy'), eq(auditLog.targetId, copy.id)));
      expect(entry?.details).toMatchObject({ from: questionId, complete: false });

      // Finishing the draft in their own proposals sends it, with the reference kept.
      await call('post', `/authoring/questions/${copy.id}/tests`, owner.cookie)
        .send({ isSample: false, args: [7, 8], expected: '15' })
        .expect(201);
      const refreshed = authoredQuestionSchema.parse(
        (await call('get', `/authoring/questions/${copy.id}`, owner.cookie).expect(200)).body,
      );
      expect(refreshed.missing).toEqual(['A reference solution accepted on the current tests']);
    });

    test('a complete copy goes straight to review, reference solution included', async () => {
      const { owner, e, questionId } = await usedInPublished();
      await endEvent(e.id);
      await db
        .update(questions)
        .set({
          statement: 'Return the sum of a and b. Both fit in 32 bits.',
          difficulty: 'EASY',
          topics: ['math'],
        })
        .where(eq(questions.id, questionId));
      const [q] = await db.select().from(questions).where(eq(questions.id, questionId));
      await db.insert(tests).values({
        questionId,
        position: 3,
        isSample: false,
        args: [20, 22],
        expected: 42,
      });
      // The account's reference was accepted on the revision before this test, so re-accept.
      await db.insert(submissions).values({
        userId: owner.id,
        questionId,
        purpose: 'REFERENCE',
        mode: 'SUBMIT',
        language: 'PYTHON',
        code: 'def add(a, b):\n    return a + b\n',
        idempotencyKey: randomUUID(),
        status: 'DONE',
        verdict: 'ACCEPTED',
        testsTotal: 3,
        testsPassed: 3,
        revision: q!.revision,
      });
      const copy = authoredQuestionSchema.parse(
        (await proposeOf(questionId, owner.cookie).expect(200)).body,
      );
      expect(copy).toMatchObject({ status: 'SUBMITTED', missing: [] });
    });
  });
});
