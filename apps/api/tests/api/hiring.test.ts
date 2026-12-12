import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { managedEventSchema } from '../../src/contracts/events.js';
import {
  candidateReportSchema,
  hiringInviteSchema,
  hiringResultsSchema,
  hiringStartedSchema,
  inviteCheckSchema,
  inviteListSchema,
} from '../../src/contracts/hiring.js';
import { authoredQuestionSchema } from '../../src/contracts/authoring.js';
import { attemptSchema } from '../../src/contracts/mock.js';
import { submissionSummarySchema } from '../../src/contracts/submissions.js';
import { workspaceSchema } from '../../src/contracts/workspaces.js';
import {
  attempts,
  events,
  integritySignals,
  invites,
  mcqOptions,
  questions,
  submissions,
  userEmails,
} from '../../src/db/schema/index.js';
import type { Email } from '../../src/email/mailer.js';
import { deleteOldCandidates } from '../../src/modules/hiring/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const hour = 3_600_000;

describe('hiring tests (HIRE-1 to HIRE-7)', () => {
  const { app, database, mailer } = useTestApp({ ownDatabase: true });
  const { db } = database;
  let ip = 0;

  function call(
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    cookie?: string,
  ) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `192.0.2.${(++ip % 250) + 1}`);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  async function person(email = `c${randomUUID().slice(0, 8)}@example.org`) {
    const res = await call('post', '/auth/register')
      .send({ username: `h${randomUUID().slice(0, 8)}`, email, password: 'violet-tram-harbour-42' })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id, username } = userSchema.parse(res.body);
    await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    return { id, username, email, cookie };
  }

  /** A global, published MCQ anyone can practise. */
  async function globalMcq() {
    const author = await person();
    const [q] = await db
      .insert(questions)
      .values({
        authorId: author.id,
        type: 'MCQ',
        status: 'PUBLISHED',
        slug: `mcq-${randomUUID().slice(0, 8)}`,
        title: 'Big-O of binary search',
        difficulty: 'EASY',
        topics: ['searching'],
        statement: 'What is the time complexity of binary search on a sorted array?',
        solution: 'It halves the range each step.',
      })
      .returning();
    await db.insert(mcqOptions).values([
      { questionId: q!.id, position: 1, body: 'O(n)', isCorrect: false },
      { questionId: q!.id, position: 2, body: 'O(log n)', isCorrect: true },
    ]);
    return q!.id;
  }

  /** A complete coding question of the company, with an accepted reference. */
  async function ownCoding(ws: string, owner: { id: string; cookie: string }) {
    const q = authoredQuestionSchema.parse(
      (
        await call('post', '/authoring/questions', owner.cookie)
          .send({ type: 'CODING', title: 'Add', workspaceId: ws })
          .expect(201)
      ).body,
    );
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

  /** A published, open hiring test with one own coding and one global MCQ question. */
  async function openTest(minutes = 30) {
    const owner = await person(`hr@co${randomUUID().slice(0, 6)}.in`);
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type: 'COMPANY', name: 'Acme Labs', email: owner.email })
          .expect(201)
      ).body,
    );
    const e = managedEventSchema.parse(
      (
        await call('post', `/workspaces/${ws.id}/events`, owner.cookie)
          .send({
            title: 'Backend engineer',
            startsAt: new Date(Date.now() + hour).toISOString(),
            endsAt: new Date(Date.now() + 48 * hour).toISOString(),
            durationMinutes: minutes,
          })
          .expect(201)
      ).body,
    );
    const coding = await ownCoding(ws.id, owner);
    const mcq = await globalMcq();
    const set = managedEventSchema.parse(
      (
        await call('put', `/workspaces/${ws.id}/events/${e.id}/questions`, owner.cookie)
          .send([
            { questionId: coding, points: 60 },
            { questionId: mcq, points: 40 },
          ])
          .expect(200)
      ).body,
    );
    const publish = await call('post', `/workspaces/${ws.id}/events/${e.id}/publish`, owner.cookie);
    expect(publish.status, JSON.stringify(publish.body)).toBe(200);
    await db
      .update(events)
      .set({ startsAt: new Date(Date.now() - 60_000) })
      .where(eq(events.id, e.id));
    const base = `/workspaces/${ws.id}/events/${e.id}`;
    return { owner, ws: ws.id, id: e.id, base, set, coding, mcq };
  }

  async function linkFor(to: string) {
    for (let i = 0; i < 50; i++) {
      const found: Email | undefined = mailer.sent.findLast(
        (m) => m.to === to && m.subject.includes('invited you to a coding test'),
      );
      if (found) return /\/hiring\/([\w-]+)/.exec(found.text)![1]!;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No invite to ${to}`);
  }

  async function invited(t: Awaited<ReturnType<typeof openTest>>) {
    const who = await person();
    await call('post', `${t.base}/invites`, t.owner.cookie)
      .send({ emails: [who.email] })
      .expect(201);
    return { ...who, token: await linkFor(who.email) };
  }

  test('AC-HIRE-1.1: own and published global questions mix, with a note', async () => {
    const t = await openTest();
    expect(t.set.questions.map((q) => [q.type, q.global])).toEqual([
      ['CODING', false],
      ['MCQ', true],
    ]);
  });

  test('AC-HIRE-2.2: a CSV is checked before sending; repeats use one place', async () => {
    const t = await openTest();
    const check = inviteCheckSchema.parse(
      (
        await call('post', `${t.base}/invites/check`, t.owner.cookie)
          .send({ emails: ['A@x.org', 'a@x.org', 'not-an-email', 'b@x.org', ''] })
          .expect(200)
      ).body,
    );
    expect(check).toMatchObject({
      valid: ['a@x.org', 'b@x.org'],
      invalid: ['not-an-email'],
      repeated: ['a@x.org'],
      alreadyInvited: [],
      placesLeft: 30,
    });
    // Invalid lines stop the send.
    expect(
      errorCode(
        await call('post', `${t.base}/invites`, t.owner.cookie)
          .send({ emails: ['a@x.org', 'nope'] })
          .expect(400),
      ),
    ).toBe('VALIDATION_FAILED');
    const list = inviteListSchema.parse(
      (
        await call('post', `${t.base}/invites`, t.owner.cookie)
          .send({ emails: ['A@x.org', 'a@x.org', 'b@x.org'] })
          .expect(201)
      ).body,
    );
    expect(list.invites.map((i) => i.email)).toEqual(['a@x.org', 'b@x.org']);
    expect(list.placesLeft).toBe(28);
    const again = inviteCheckSchema.parse(
      (
        await call('post', `${t.base}/invites/check`, t.owner.cookie)
          .send({ emails: ['a@x.org'] })
          .expect(200)
      ).body,
    );
    expect(again.alreadyInvited).toEqual(['a@x.org']);
    // An unused invite can be withdrawn.
    await call('delete', `${t.base}/invites/${list.invites[1]!.id}`, t.owner.cookie).expect(204);
  });

  test('AC-HIRE-2.1: a link for another email shows nothing', async () => {
    const t = await openTest();
    const c = await invited(t);
    const other = await person();
    const res = await call('get', `/hiring-invites/${c.token}`, other.cookie).expect(403);
    expect(errorCode(res)).toBe('NOT_ALLOWED');
    expect(JSON.stringify(res.body)).not.toContain('Backend engineer');
    await call('get', `/hiring-invites/${c.token}`).expect(401);
  });

  test('AC-HIRE-4.1 and 3.1: no questions without consent; full length near the close', async () => {
    const t = await openTest(60);
    const c = await invited(t);
    const view = hiringInviteSchema.parse(
      (await call('get', `/hiring-invites/${c.token}`, c.cookie).expect(200)).body,
    );
    expect(view).toMatchObject({ company: 'Acme Labs', state: 'OPEN', questionCount: 2 });
    expect(view.notice.join(' ')).toMatch(/switch away from this tab/);
    await call('post', `/hiring-invites/${c.token}/start`, c.cookie).send({}).expect(400);
    await call('post', `/hiring-invites/${c.token}/start`, c.cookie)
      .send({ consent: false })
      .expect(400);
    expect(await db.$count(attempts, eq(attempts.userId, c.id))).toBe(0);

    // Five minutes before the close, they still get all 60 minutes.
    await db
      .update(events)
      .set({ endsAt: new Date(Date.now() + 5 * 60_000) })
      .where(eq(events.id, t.id));
    const { attemptId } = hiringStartedSchema.parse(
      (
        await call('post', `/hiring-invites/${c.token}/start`, c.cookie)
          .send({ consent: true })
          .expect(201)
      ).body,
    );
    const a = attemptSchema.parse(
      (await call('get', `/attempts/${attemptId}`, c.cookie).expect(200)).body,
    );
    const length = Date.parse(a.deadlineAt) - Date.parse(a.startedAt);
    expect(length).toBe(60 * 60_000);
    expect(a.kind).toBe('HIRING');
    expect(a.questions.map((q) => q.type)).toEqual(['CODING', 'MCQ']);
    expect(a.questions[0]!.coding).toMatchObject({
      hintCount: 0,
      hasSolution: false,
      solved: null,
    });
  });

  test('AC-HIRE-3.2, 4.2, 5.1, 6.1: one go, signals, a ranked list and no leaks', async () => {
    const t = await openTest();
    const c = await invited(t);
    const slow = await invited(t);
    const never = await invited(t);
    const start = async (who: { token: string; cookie: string }) =>
      hiringStartedSchema.parse(
        (
          await call('post', `/hiring-invites/${who.token}/start`, who.cookie)
            .send({ consent: true })
            .expect(201)
        ).body,
      ).attemptId;
    const attemptId = await start(c);
    // Starting again while running returns the same attempt.
    expect(await start(c)).toBe(attemptId);

    // Two tab switches and one paste; the pasted text is never sent.
    await call('post', `/attempts/${attemptId}/activity`, c.cookie)
      .send({ questionId: t.coding, seconds: 30, signals: [{ kind: 'TAB_HIDDEN' }] })
      .expect(204);
    await call('post', `/attempts/${attemptId}/activity`, c.cookie)
      .send({
        questionId: t.coding,
        seconds: 0,
        signals: [{ kind: 'TAB_HIDDEN' }, { kind: 'PASTE', size: 42 }],
      })
      .expect(204);
    // The right MCQ answer, and an accepted Submit judged by the fake judge here.
    await call('put', `/attempts/${attemptId}/answers/${t.mcq}`, c.cookie)
      .send({ chosen: [2] })
      .expect(204);
    const sent = submissionSummarySchema.parse(
      (
        await call('post', '/submissions', c.cookie)
          .set('Idempotency-Key', randomUUID())
          .send({
            questionId: t.coding,
            attemptId,
            mode: 'SUBMIT',
            language: 'PYTHON',
            code: 'def add(a, b):\n    return a + b\n',
          })
          .expect(201)
      ).body,
    );
    await db
      .update(submissions)
      .set({
        status: 'DONE',
        verdict: 'ACCEPTED',
        testsPassed: 2,
        testsTotal: 2,
        judgedAt: new Date(),
      })
      .where(eq(submissions.id, sent.id));
    // The candidate learns nothing about correctness (AC-HIRE-6.1).
    const mine = (await call('get', `/submissions/${sent.id}`, c.cookie).expect(200)).body as {
      verdict: unknown;
      tests: unknown[];
    };
    expect(mine.verdict).toBeNull();
    expect(mine.tests).toEqual([]);
    await call('post', `/attempts/${attemptId}/finish`, c.cookie).expect(200);
    const after = await call('get', `/attempts/${attemptId}`, c.cookie).expect(200);
    expect(JSON.stringify(after.body)).not.toMatch(/isCorrect|earned|score/);
    await call('get', `/attempts/${attemptId}/report`, c.cookie).expect(404);
    expect(
      errorCode(
        await call('post', `/hiring-invites/${c.token}/start`, c.cookie)
          .send({ consent: true })
          .expect(409),
      ),
    ).toBe('ATTEMPT_FINISHED');

    // A slower candidate who gets only the MCQ.
    const slowId = await start(slow);
    await call('put', `/attempts/${slowId}/answers/${t.mcq}`, slow.cookie)
      .send({ chosen: [2] })
      .expect(204);
    await db
      .update(attempts)
      .set({ finishedAt: new Date(Date.now() + 5 * 60_000) })
      .where(eq(attempts.id, slowId));

    const results = hiringResultsSchema.parse(
      (await call('get', `${t.base}/candidates`, t.owner.cookie).expect(200)).body,
    );
    expect(results.maxScore).toBe(100);
    expect(results.items.map((r) => [r.email, r.rank, r.score, r.state])).toEqual([
      [c.email, 1, 100, 'FINISHED'],
      [slow.email, 2, 40, 'FINISHED'],
      [never.email, null, null, 'INVITED'],
    ]);
    expect(results.items[0]).toMatchObject({ tabSwitches: 2, pastes: 1 });

    const report = candidateReportSchema.parse(
      (await call('get', `${t.base}/candidates/${attemptId}`, t.owner.cookie).expect(200)).body,
    );
    expect(report.score).toBe(100);
    expect(report.questions[0]).toMatchObject({ verdict: 'ACCEPTED', language: 'PYTHON' });
    expect(report.signals.map((s) => [s.kind, s.size])).toEqual([
      ['TAB_HIDDEN', null],
      ['TAB_HIDDEN', null],
      ['PASTE', 42],
    ]);
    expect(report.signals.every((s) => s.occurredAt)).toBe(true);

    // The CSV matches the page.
    const csv = await call('get', `${t.base}/candidates.csv`, t.owner.cookie).expect(200);
    const rows = csv.text.trim().split('\r\n');
    expect(rows[0]).toBe(
      'rank,email,username,state,score,max_score,started_at,seconds_used,tab_switches,pastes',
    );
    expect(rows[1]!.split(',').slice(0, 5)).toEqual(['1', c.email, c.username, 'FINISHED', '100']);
    expect(rows).toHaveLength(4);

    // Other candidates' data never reaches a candidate.
    await call('get', `${t.base}/candidates`, c.cookie).expect(404);
  });

  test('HIRE-7: the owner deletes a candidate; everything goes after 180 days', async () => {
    const t = await openTest();
    const c = await invited(t);
    const attemptId = hiringStartedSchema.parse(
      (
        await call('post', `/hiring-invites/${c.token}/start`, c.cookie)
          .send({ consent: true })
          .expect(201)
      ).body,
    ).attemptId;
    await call('post', `/attempts/${attemptId}/activity`, c.cookie)
      .send({ questionId: t.coding, seconds: 5, signals: [{ kind: 'PASTE', size: 3 }] })
      .expect(204);
    await call('delete', `${t.base}/candidates/${attemptId}`, t.owner.cookie).expect(204);
    expect(await db.$count(attempts, eq(attempts.id, attemptId))).toBe(0);
    expect(await db.$count(integritySignals, eq(integritySignals.attemptId, attemptId))).toBe(0);
    expect(await db.$count(invites, eq(invites.email, c.email))).toBe(0);

    // AC-HIRE-7.1: 180 days after the close, nothing is left.
    const d = await invited(t);
    await call('post', `/hiring-invites/${d.token}/start`, d.cookie)
      .send({ consent: true })
      .expect(201);
    await db
      .update(events)
      .set({
        startsAt: new Date(Date.now() - 200 * 24 * hour),
        endsAt: new Date(Date.now() - 181 * 24 * hour),
      })
      .where(eq(events.id, t.id));
    expect(await deleteOldCandidates(db)).toBeGreaterThanOrEqual(1);
    expect(await db.$count(attempts, eq(attempts.eventId, t.id))).toBe(0);
    expect(await db.$count(invites, eq(invites.eventId, t.id))).toBe(0);
    expect(await db.$count(submissions, eq(submissions.userId, d.id))).toBe(0);
  });
});
