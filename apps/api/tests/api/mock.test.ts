import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { claimedJobSchema } from '../../src/contracts/judge.js';
import { attemptSchema, mockListSchema, reportSchema } from '../../src/contracts/mock.js';
import {
  attempts,
  judgeJobs,
  mcqOptions,
  questions,
  solves,
  tests,
} from '../../src/db/schema/index.js';
import { addJudge } from '../../src/modules/submissions/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('mock tests (MOCK-1 to MOCK-5)', () => {
  // Its own database: the question pool and the judge queue are counted.
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;
  let judgeToken = '';
  let ip = 0;

  type Person = { id: string; username: string; cookie: string };

  async function signUp(): Promise<Person> {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.18.0.${(++ip % 250) + 1}`)
      .send({
        username: `m${tag}`,
        email: `m${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    return {
      ...userSchema.parse(res.body),
      cookie: header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!,
    };
  }

  const as = (p: Person) => ({
    get: (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', p.cookie),
    post: (path: string, body: object = {}) =>
      request(app)
        .post(`/api/v1${path}`)
        .set('Origin', testOrigin)
        .set('Cookie', p.cookie)
        .send(body),
    put: (path: string, body: object) =>
      request(app)
        .put(`/api/v1${path}`)
        .set('Origin', testOrigin)
        .set('Cookie', p.cookie)
        .send(body),
    patch: (path: string, body: object) =>
      request(app)
        .patch(`/api/v1${path}`)
        .set('Origin', testOrigin)
        .set('Cookie', p.cookie)
        .send(body),
  });

  const topic = `t${randomUUID().slice(0, 6)}`;
  let author: Person;
  const coding: Record<'EASY' | 'MEDIUM' | 'HARD', string> = { EASY: '', MEDIUM: '', HARD: '' };
  const mcq: string[] = [];

  beforeAll(async () => {
    judgeToken = await addJudge(db(), 'judge-mock', 2);
    author = await signUp();
    for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
      const [q] = await db()
        .insert(questions)
        .values({
          authorId: author.id,
          type: 'CODING',
          status: 'PUBLISHED',
          slug: `mock-${difficulty.toLowerCase()}-${topic}`,
          title: `Add (${difficulty})`,
          statement: 'Add two numbers together.',
          difficulty,
          topics: [topic],
          hints: ['Use +'],
          solution: 'Return a + b.',
          signature: {
            name: 'add',
            params: [
              { name: 'a', type: 'int' },
              { name: 'b', type: 'int' },
            ],
            returns: 'int',
          },
        })
        .returning();
      await db()
        .insert(tests)
        .values([
          { questionId: q!.id, position: 1, isSample: true, args: [1, 2], expected: 3 },
          { questionId: q!.id, position: 2, isSample: false, args: [7, 8], expected: 15 },
        ]);
      coding[difficulty] = q!.id;
    }
    for (let i = 1; i <= 6; i++) {
      const [q] = await db()
        .insert(questions)
        .values({
          authorId: author.id,
          type: 'MCQ',
          status: 'PUBLISHED',
          slug: `mock-mcq-${i}-${topic}`,
          title: `MCQ ${i}`,
          statement: `Pick the right option for question ${i}.`,
          difficulty: 'EASY',
          topics: [topic],
          solution: `Explanation ${i}: the first option is right.`,
        })
        .returning();
      await db()
        .insert(mcqOptions)
        .values([
          { questionId: q!.id, position: 1, body: 'Right', isCorrect: true },
          { questionId: q!.id, position: 2, body: 'Wrong', isCorrect: false },
          { questionId: q!.id, position: 3, body: 'Also right', isCorrect: i === 6 },
        ]);
      mcq.push(q!.id);
    }
  });

  const settings = (over: object = {}) => ({
    minutes: 30,
    codingCount: 1,
    mcqCount: 5,
    difficulty: null,
    topics: [topic],
    ...over,
  });

  async function start(p: Person, over: object = {}) {
    const res = await as(p).post('/mock-tests', settings(over)).expect(201);
    return attemptSchema.parse(res.body);
  }

  const judge = () => ({
    post: (path: string, body: object = {}) =>
      request(app)
        .post(`/api/v1/internal/judge${path}`)
        .set('Authorization', `Bearer ${judgeToken}`)
        .send(body),
  });

  async function judgeNext(verdict: 'ACCEPTED' | 'WRONG_ANSWER') {
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    await judge()
      .post(`/jobs/${job.submissionId}/result`, {
        leaseToken: job.leaseToken,
        verdict,
        timeMs: 5,
        memoryKb: 9000,
        compileOutput: null,
        tests: [1, 2].map((position) => ({ position, verdict, timeMs: 5, memoryKb: 9000 })),
      })
      .expect(204);
  }

  function submit(p: Person, attemptId: string | null, questionId: string) {
    return request(app)
      .post('/api/v1/submissions')
      .set('Origin', testOrigin)
      .set('Cookie', p.cookie)
      .set('Idempotency-Key', randomUUID())
      .send({
        attemptId,
        questionId,
        mode: 'SUBMIT',
        language: 'PYTHON',
        code: 'def add(a, b):\n    return a + b\n',
      });
  }

  const endNow = (id: string) =>
    db()
      .update(attempts)
      .set({
        // Time runs out right now, after anything already sent.
        startedAt: sql`now() - interval '30 minutes'`,
        deadlineAt: sql`now()`,
      })
      .where(eq(attempts.id, id));

  test('settings outside the limits are refused', async () => {
    const p = await signUp();
    for (const bad of [
      { minutes: 10 },
      { minutes: 181 },
      { codingCount: 4 },
      { mcqCount: 31 },
      { codingCount: 0, mcqCount: 0 },
    ])
      expect((await as(p).post('/mock-tests', settings(bad))).status).toBe(400);
  });

  test('too few matching questions: it does not start and says how many there are (AC-MOCK-1.1)', async () => {
    const p = await signUp();
    const check = await as(p).post('/mock-tests/check', settings({ codingCount: 3, mcqCount: 10 }));
    expect(check.body).toEqual({
      coding: { wanted: 3, available: 3 },
      mcq: { wanted: 10, available: 6 },
    });
    const res = await as(p).post('/mock-tests', settings({ mcqCount: 10 }));
    expect(res.status).toBe(409);
    expect(errorCode(res)).toBe('NOT_ENOUGH_QUESTIONS');
    expect(errorBodySchema.parse(res.body).error.message).toContain('6 MCQs');
    expect(await db().$count(attempts, eq(attempts.userId, p.id))).toBe(0);
  });

  test('only unsolved coding questions are chosen (AC-MOCK-2.1)', async () => {
    const p = await signUp();
    for (const id of [coding.EASY, coding.HARD])
      await db()
        .insert(solves)
        .values({
          userId: p.id,
          questionId: id,
          solvedAt: sql`now()`,
          solvedOn: sql`current_date`,
        });
    const t = await start(p, { mcqCount: 0 });
    expect(t.questions.map((q) => q.coding?.id)).toEqual([coding.MEDIUM]);
    expect(t.questions[0]!.points).toBe(20);
    const again = await as(p).post('/mock-tests', settings({ mcqCount: 0 }));
    expect(errorCode(again)).toBe('MOCK_RUNNING');
  });

  test('MCQs not seen before come first (MOCK-2)', async () => {
    const p = await signUp();
    const first = await start(p, { codingCount: 0, mcqCount: 3 });
    await as(p).post(`/attempts/${first.id}/finish`).expect(200);
    const second = await start(p, { codingCount: 0, mcqCount: 3 });
    const a = first.questions.map((q) => q.mcq!.id);
    const b = second.questions.map((q) => q.mcq!.id);
    expect(b.filter((id) => a.includes(id))).toEqual([]);
  });

  test('the test never sends MCQ answers or explanations (AC-MOCK-4.2)', async () => {
    const p = await signUp();
    const t = await start(p, { codingCount: 0, mcqCount: 6 });
    const body = JSON.stringify((await as(p).get(`/attempts/${t.id}`).expect(200)).body);
    expect(body).not.toContain('isCorrect');
    expect(body).not.toContain('Explanation');
    expect(t.questions.find((q) => q.mcq!.id === mcq[5])!.mcq!.multiple).toBe(true);
    // Others can't see it at all.
    await as(await signUp())
      .get(`/attempts/${t.id}`)
      .expect(404);
    await as(p).get(`/attempts/${t.id}/report`).expect(403);
  });

  test('answers are saved and come back after a reload (AC-MOCK-3.1)', async () => {
    const p = await signUp();
    const t = await start(p, { codingCount: 0, mcqCount: 2 });
    const q = t.questions[0]!.mcq!.id;
    await as(p)
      .put(`/attempts/${t.id}/answers/${q}`, { chosen: [2] })
      .expect(204);
    await as(p)
      .put(`/attempts/${t.id}/answers/${q}`, { chosen: [3, 1] })
      .expect(204);
    await as(p).post(`/attempts/${t.id}/activity`, { questionId: q, seconds: 30 }).expect(204);
    await as(p).post(`/attempts/${t.id}/activity`, { questionId: q, seconds: 15 }).expect(204);
    expect((await as(p).put(`/attempts/${t.id}/answers/${q}`, { chosen: [9] })).status).toBe(400);
    const back = attemptSchema.parse((await as(p).get(`/attempts/${t.id}`).expect(200)).body);
    expect(back.answers).toEqual([{ questionId: q, chosen: [1, 3], secondsSpent: 45 }]);
    expect(back.deadlineAt).toBe(t.deadlineAt);
  });

  test('after the deadline, answers and submissions are refused (AC-MOCK-3.2)', async () => {
    const p = await signUp();
    const t = await start(p);
    const mcqId = t.questions.find((q) => q.type === 'MCQ' && !q.mcq!.multiple)!.mcq!.id;
    await as(p)
      .put(`/attempts/${t.id}/answers/${mcqId}`, { chosen: [1] })
      .expect(204);
    await endNow(t.id);
    const late = await as(p).put(`/attempts/${t.id}/answers/${mcqId}`, { chosen: [2] });
    expect(late.status).toBe(409);
    expect(errorCode(late)).toBe('ATTEMPT_FINISHED');
    const lateSubmit = await submit(p, t.id, t.questions[0]!.coding!.id);
    expect(errorCode(lateSubmit)).toBe('ATTEMPT_FINISHED');
    const report = reportSchema.parse(
      (await as(p).get(`/attempts/${t.id}/report`).expect(200)).body,
    );
    expect(report.questions.find((q) => q.questionId === mcqId)!.earned).toBe(2);
  });

  test('a Submit sent in time but judged later counts (AC-MOCK-3.3), and marks 26 of 30 (AC-MOCK-4.1)', async () => {
    await db().delete(judgeJobs);
    const p = await signUp();
    // With Easy and Hard solved, the coding question is the Medium one, worth 20.
    for (const id of [coding.EASY, coding.HARD])
      await db()
        .insert(solves)
        .values({
          userId: p.id,
          questionId: id,
          solvedAt: sql`now()`,
          solvedOn: sql`current_date`,
        });
    const t = await start(p);
    const codingQ = t.questions.find((q) => q.type === 'CODING')!;
    expect(codingQ.coding!.id).toBe(coding.MEDIUM);
    await submit(p, t.id, codingQ.coding!.id).expect(201);
    const mcqs = t.questions.filter((q) => q.type === 'MCQ').map((q) => q.mcq!);
    for (const [i, q] of mcqs.entries()) {
      const right = q.id === mcq[5] ? [1, 3] : [1];
      await as(p)
        .put(`/attempts/${t.id}/answers/${q.id}`, { chosen: i < 3 ? right : [2] })
        .expect(204);
    }
    await endNow(t.id);
    await judgeNext('ACCEPTED');

    const report = reportSchema.parse(
      (await as(p).get(`/attempts/${t.id}/report`).expect(200)).body,
    );
    expect([report.score, report.maxScore]).toEqual([26, 30]);
    const c = report.questions.find((q) => q.type === 'CODING')!;
    expect(c).toMatchObject({ earned: codingQ.points, submits: 1, verdict: 'ACCEPTED' });
    const m = report.questions.find((q) => q.type === 'MCQ')!;
    expect(m.explanation).toContain('Explanation');
    expect(m.options!.some((o) => o.isCorrect)).toBe(true);

    // Solving in a mock test counts as a solve (PRD 6.7).
    expect(await db().$count(solves, eq(solves.userId, p.id))).toBe(3);
  });

  test('being tested blocks hints, the solution and practice on that question (AC-PRAC-4.2)', async () => {
    const p = await signUp();
    const t = await start(p, { mcqCount: 0, difficulty: 'EASY' });
    const slug = `mock-easy-${topic}`;
    expect(t.questions[0]!.coding!.id).toBe(coding.EASY);
    for (const path of [`/questions/${slug}/hints/1`, `/questions/${slug}/solution`]) {
      const res = await as(p).get(path);
      expect(res.status).toBe(403);
      expect(errorCode(res)).toBe('BEING_TESTED');
    }
    expect(errorCode(await submit(p, null, coding.EASY))).toBe('BEING_TESTED');
    await as(p).get(`/questions/mock-hard-${topic}/hints/1`).expect(200);

    await as(p).post(`/attempts/${t.id}/finish`).expect(200);
    await as(p).get(`/questions/${slug}/hints/1`).expect(200);
    await db().delete(judgeJobs);
  });

  test('history shows scores and notes; profiles never show mock tests (MOCK-5, AC-MOCK-5.1)', async () => {
    const p = await signUp();
    const t = await start(p, { codingCount: 0, mcqCount: 2 });
    const running = mockListSchema.parse((await as(p).get('/mock-tests').expect(200)).body);
    expect(running.mocks[0]).toMatchObject({ id: t.id, score: null, maxScore: 4, minutes: 30 });

    await as(p).post(`/attempts/${t.id}/finish`).expect(200);
    await as(p).patch(`/attempts/${t.id}/notes`, { notes: 'Read options twice.' }).expect(204);
    const done = mockListSchema.parse((await as(p).get('/mock-tests').expect(200)).body);
    expect(done.mocks[0]).toMatchObject({ id: t.id, score: 0 });
    expect(done.mocks[0]!.finishedAt).not.toBeNull();
    const report = reportSchema.parse(
      (await as(p).get(`/attempts/${t.id}/report`).expect(200)).body,
    );
    expect(report.notes).toBe('Read options twice.');

    const profile = JSON.stringify(
      (await request(app).get(`/api/v1/users/${p.username}`).expect(200)).body,
    );
    expect(profile).not.toContain('mock');
    expect(profile).not.toContain(t.id);
  });
});
