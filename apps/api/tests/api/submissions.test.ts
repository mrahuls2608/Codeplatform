import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { claimedJobSchema, judgeTestsSchema } from '../../src/contracts/judge.js';
import { submissionSchema, submissionSummarySchema } from '../../src/contracts/submissions.js';
import { judgeJobs, questions, solves, submissions, tests } from '../../src/db/schema/index.js';
import { addJudge, failExhaustedJobs } from '../../src/modules/submissions/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('submissions and the judge queue', () => {
  // Its own database: claiming takes the next job from the whole queue.
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;

  let ip = 0;
  const nextIp = () => `198.51.100.${(++ip % 250) + 1}`;

  async function signUp(): Promise<{ id: string; cookie: string }> {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp())
      .send({
        username: `s${tag}`,
        email: `s${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    return {
      id: userSchema.parse(res.body).id,
      cookie: header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!,
    };
  }

  /** A published question with two samples and two hidden tests. */
  async function makeQuestion(authorId: string, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
    const [q] = await db()
      .insert(questions)
      .values({
        authorId,
        type: 'CODING',
        status,
        slug: status === 'PUBLISHED' ? `q-${randomUUID().slice(0, 8)}` : null,
        title: 'Add two numbers',
        difficulty: 'EASY',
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
        { questionId: q!.id, position: 2, isSample: true, args: [-1, 1], expected: 0 },
        { questionId: q!.id, position: 3, isSample: false, args: [100, 200], expected: 300 },
        { questionId: q!.id, position: 4, isSample: false, args: [7, 8], expected: 15 },
      ]);
    return q!;
  }

  function submit(cookie: string, body: Record<string, unknown>, key: string = randomUUID()) {
    return request(app)
      .post('/api/v1/submissions')
      .set('Origin', testOrigin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', key)
      .send({
        mode: 'SUBMIT',
        language: 'PYTHON',
        code: 'def add(a, b):\n    return a + b\n',
        ...body,
      });
  }

  let judgeToken = '';
  let otherJudgeToken = '';
  const judge = (token = judgeToken) => ({
    post: (path: string, body: object = {}) =>
      request(app)
        .post(`/api/v1/internal/judge${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body),
    get: (path: string) =>
      request(app).get(`/api/v1/internal/judge${path}`).set('Authorization', `Bearer ${token}`),
  });

  /** Claims until the queue is empty, so each test starts clean. */
  async function emptyQueue() {
    await db().delete(judgeJobs);
  }

  beforeAll(async () => {
    judgeToken = await addJudge(db(), 'judge-a', 2);
    otherJudgeToken = await addJudge(db(), 'judge-b', 1);
  });

  test('needs an Idempotency-Key with a UUID', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const res = await submit(cookie, { questionId: q.id }, 'not-a-uuid').expect(400);
    expect(errorBodySchema.parse(res.body).error.fields).toHaveProperty('Idempotency-Key');
  });

  test('queues a Submit against every test, and a Run against the samples', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = submissionSummarySchema.parse(
      (await submit(cookie, { questionId: q.id }).expect(201)).body,
    );
    expect(sent).toMatchObject({ status: 'QUEUED', verdict: null, testsTotal: 4, mode: 'SUBMIT' });
    const run = submissionSummarySchema.parse(
      (await submit(cookie, { questionId: q.id, mode: 'RUN' }).expect(201)).body,
    );
    expect(run.testsTotal).toBe(2);
    const [job] = await db().select().from(judgeJobs).where(eq(judgeJobs.submissionId, sent.id));
    expect(job?.priority).toBe(2);
    await emptyQueue();
  });

  test('a repeated request returns the first submission; a changed body is refused', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const key = randomUUID();
    const first = (await submit(cookie, { questionId: q.id }, key).expect(201)).body as {
      id: string;
    };
    const again = (await submit(cookie, { questionId: q.id }, key).expect(200)).body as {
      id: string;
    };
    expect(again.id).toBe(first.id);
    const changed = await submit(cookie, { questionId: q.id, language: 'JAVA' }, key).expect(409);
    expect(errorCode(changed)).toBe('IDEMPOTENCY_CONFLICT');
    expect(await db().$count(submissions, eq(submissions.idempotencyKey, key))).toBe(1);
    await emptyQueue();
  });

  test('two copies sent at once make one submission', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const key = randomUUID();
    const results = await Promise.all(
      [1, 2, 3].map(() => submit(cookie, { questionId: q.id }, key)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(await db().$count(submissions, eq(submissions.idempotencyKey, key))).toBe(1);
    await emptyQueue();
  });

  test('unpublished questions are hidden; their editors can send reference solutions', async () => {
    const author = await signUp();
    const stranger = await signUp();
    const draft = await makeQuestion(author.id, 'DRAFT');
    expect(errorCode(await submit(stranger.cookie, { questionId: draft.id }).expect(404))).toBe(
      'NOT_FOUND',
    );
    expect(
      errorCode(
        await submit(stranger.cookie, { questionId: draft.id, reference: true }).expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    const ref = (await submit(author.cookie, { questionId: draft.id, reference: true }).expect(201))
      .body as {
      id: string;
    };
    const [row] = await db().select().from(submissions).where(eq(submissions.id, ref.id));
    expect(row?.purpose).toBe('REFERENCE');
    await emptyQueue();
  });

  test('attempts are refused until mock tests exist', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    await submit(cookie, { questionId: q.id, attemptId: randomUUID() }).expect(404);
  });

  test('limits Submit to 6 a minute per person', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    for (let i = 0; i < 6; i++) await submit(cookie, { questionId: q.id }).expect(201);
    const res = await submit(cookie, { questionId: q.id }).expect(429);
    expect(errorCode(res)).toBe('TOO_MANY_REQUESTS');
    await submit(cookie, { questionId: q.id, mode: 'RUN' }).expect(201);
    await emptyQueue();
  });

  test('judges need a valid token', async () => {
    await judge('x'.repeat(40)).post('/claim').expect(401);
    await request(app).post('/api/v1/internal/judge/claim').expect(401);
    await judge().post('/claim').expect(204);
  });

  test('a claimed job carries the program, the marker and the limits; tests come encoded', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };

    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    expect(job).toMatchObject({
      submissionId: sent.id,
      attempt: 1,
      language: 'PYTHON',
      sourceFile: 'main.py',
      returns: 'int',
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      samplesOnly: false,
      stopAtFirstFailure: true,
    });
    expect(job.program).toContain('def add(a, b):');
    expect(job.program).toContain(job.marker);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, sent.id));
    expect(row?.status).toBe('RUNNING');

    const suite = judgeTestsSchema.parse(
      (await judge().get(`/questions/${q.id}/tests?revision=${job.revision}`).expect(200)).body,
    );
    expect(suite.tests.map((t) => [t.position, t.isSample, t.stdin, t.expected])).toEqual([
      [1, true, '1\n2\n', 3],
      [2, true, '-1\n1\n', 0],
      [3, false, '100\n200\n', 300],
      [4, false, '7\n8\n', 15],
    ]);
    await judge()
      .get(`/questions/${q.id}/tests?revision=${job.revision + 1}`)
      .expect(409);
    await emptyQueue();
  });

  test('keeps a long value as text all the way to the judge and back', async () => {
    const person = await signUp();
    const q = await makeQuestion((await signUp()).id);
    await db()
      .update(questions)
      .set({ signature: { name: 'add', params: [{ name: 'a', type: 'long' }], returns: 'long' } })
      .where(eq(questions.id, q.id));
    await db().delete(tests).where(eq(tests.questionId, q.id));
    await db()
      .insert(tests)
      .values({
        questionId: q.id,
        position: 1,
        isSample: true,
        args: ['9007199254740993'],
        expected: '6',
      });
    const sent = (await submit(person.cookie, { questionId: q.id }).expect(201)).body as {
      id: string;
    };
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    const suite = judgeTestsSchema.parse(
      (await judge().get(`/questions/${q.id}/tests?revision=${job.revision}`).expect(200)).body,
    );
    expect(suite.tests[0]).toMatchObject({ stdin: '9007199254740993\n', expected: '6' });
    await judge()
      .post(`/jobs/${sent.id}/result`, {
        leaseToken: job.leaseToken,
        verdict: 'ACCEPTED',
        timeMs: 1,
        memoryKb: 1,
        compileOutput: null,
        tests: [
          {
            position: 1,
            verdict: 'ACCEPTED',
            timeMs: 1,
            memoryKb: 1,
            returned: '6',
            printed: '',
            errorText: null,
          },
        ],
      })
      .expect(204);
    const full = submissionSchema.parse(
      (
        await request(app)
          .get(`/api/v1/submissions/${sent.id}`)
          .set('Cookie', person.cookie)
          .expect(200)
      ).body,
    );
    expect(full.tests[0]).toMatchObject({
      args: ['9007199254740993'],
      expected: '6',
      returned: '6',
    });
  });

  test('takes contest-free practice before reference jobs, oldest first', async () => {
    const author = await signUp();
    const q = await makeQuestion(author.id);
    const ref = (await submit(author.cookie, { questionId: q.id, reference: true }).expect(201))
      .body as {
      id: string;
    };
    const practice = (await submit(author.cookie, { questionId: q.id }).expect(201)).body as {
      id: string;
    };
    const first = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    const second = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    expect([first.submissionId, second.submissionId]).toEqual([practice.id, ref.id]);
    await judge().post('/claim').expect(204);
    await emptyQueue();
  });

  test('two judges claiming at once never get the same job', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    for (let i = 0; i < 4; i++) await submit(cookie, { questionId: q.id, mode: 'RUN' }).expect(201);
    const claims = await Promise.all(
      [judgeToken, otherJudgeToken, judgeToken, otherJudgeToken, judgeToken].map((t) =>
        judge(t).post('/claim'),
      ),
    );
    const ids = claims
      .filter((r) => r.status === 200)
      .map((r) => (r.body as { submissionId: string }).submissionId);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    await emptyQueue();
  });

  test('heartbeats extend the lease and save progress; only the lease holder may send them', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);

    await judge()
      .post(`/jobs/${sent.id}/heartbeat`, { leaseToken: job.leaseToken, testsPassed: 2 })
      .expect(204);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, sent.id));
    expect(row?.testsPassed).toBe(2);

    const wrong = await judge().post(`/jobs/${sent.id}/heartbeat`, {
      leaseToken: randomUUID(),
      testsPassed: 3,
    });
    expect(wrong.status).toBe(409);
    expect(errorCode(wrong)).toBe('LEASE_LOST');
    await judge(otherJudgeToken)
      .post(`/jobs/${sent.id}/heartbeat`, { leaseToken: job.leaseToken, testsPassed: 3 })
      .expect(409);
    await emptyQueue();
  });

  test('a judge that dies mid-job loses nothing: the lease runs out and the job is claimed again (NFR-4)', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    // No heartbeat, no result: the judge restarted. Until the lease ends, nobody else takes it.
    await judge().post('/claim').expect(204);
    await db()
      .update(judgeJobs)
      .set({ leaseExpiresAt: sql`now() - interval '1 second'` })
      .where(eq(judgeJobs.submissionId, sent.id));
    const again = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    expect(again).toMatchObject({ submissionId: sent.id, attempt: 2 });
    expect(again.leaseToken).not.toBe(job.leaseToken);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, sent.id));
    expect(row?.verdict).toBeNull();
    await emptyQueue();
  });

  test('a released job waits before its retry, then gets a new lease', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    await judge()
      .post(`/jobs/${sent.id}/release`, { leaseToken: job.leaseToken, reason: 'SANDBOX_FAILED' })
      .expect(204);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, sent.id));
    expect(row).toMatchObject({ status: 'QUEUED', judgeNote: 'SANDBOX_FAILED' });
    await judge().post('/claim').expect(204);

    await db()
      .update(judgeJobs)
      .set({ availableAt: sql`now()` })
      .where(eq(judgeJobs.submissionId, sent.id));
    const retry = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    expect(retry.attempt).toBe(2);
    expect(retry.leaseToken).not.toBe(job.leaseToken);
    // The old lease is dead.
    await judge()
      .post(`/jobs/${sent.id}/result`, {
        leaseToken: job.leaseToken,
        verdict: 'ACCEPTED',
        timeMs: 1,
        memoryKb: 1,
        compileOutput: null,
        tests: [],
      })
      .expect(409);
    await emptyQueue();
  });

  test('a result is saved once; hidden test data is dropped and an accepted Submit counts as solved', async () => {
    const person = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(person.cookie, { questionId: q.id }).expect(201)).body as {
      id: string;
    };
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    const result = {
      leaseToken: job.leaseToken,
      verdict: 'ACCEPTED',
      timeMs: 12,
      memoryKb: 9000,
      compileOutput: null,
      tests: [
        {
          position: 1,
          verdict: 'ACCEPTED',
          timeMs: 10,
          memoryKb: 9000,
          returned: 3,
          printed: 'hi\n',
          errorText: null,
        },
        {
          position: 2,
          verdict: 'ACCEPTED',
          timeMs: 11,
          memoryKb: 9000,
          returned: 0,
          printed: '',
          errorText: null,
        },
        // A buggy judge sending hidden data: the API must drop it.
        {
          position: 3,
          verdict: 'ACCEPTED',
          timeMs: 12,
          memoryKb: 9000,
          returned: 300,
          printed: 'secret',
        },
        { position: 4, verdict: 'ACCEPTED', timeMs: 9, memoryKb: 9000 },
      ],
    };
    await judge().post(`/jobs/${sent.id}/result`, result).expect(204);
    await judge().post(`/jobs/${sent.id}/result`, result).expect(409);

    const full = submissionSchema.parse(
      (
        await request(app)
          .get(`/api/v1/submissions/${sent.id}`)
          .set('Cookie', person.cookie)
          .expect(200)
      ).body,
    );
    expect(full).toMatchObject({
      status: 'DONE',
      verdict: 'ACCEPTED',
      testsPassed: 4,
      testsTotal: 4,
      timeMs: 12,
    });
    expect(full.tests[0]).toEqual({
      position: 1,
      isSample: true,
      verdict: 'ACCEPTED',
      timeMs: 10,
      args: [1, 2],
      expected: 3,
      returned: 3,
      printed: 'hi\n',
      errorText: null,
    });
    expect(full.tests[2]).toEqual({
      position: 3,
      isSample: false,
      verdict: 'ACCEPTED',
      timeMs: 12,
    });
    const stored = await database.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM submission_tests WHERE submission_id = $1 AND NOT is_sample AND num_nonnulls(args, expected, returned, printed, error_text) > 0`,
      [sent.id],
    );
    expect(stored.rows[0]?.n).toBe(0);
    expect(await db().$count(solves, eq(solves.userId, person.id))).toBe(1);
  });

  test('the database itself refuses hidden test data', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };
    await expect(
      database.pool.query(
        `INSERT INTO submission_tests (submission_id, position, is_sample, verdict, printed) VALUES ($1, 3, false, 'ACCEPTED', 'x')`,
        [sent.id],
      ),
    ).rejects.toThrow(/submission_tests_hidden_check/);
    await emptyQueue();
  });

  test('a job that failed three times gets JUDGE_ERROR', async () => {
    const { cookie } = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(cookie, { questionId: q.id }).expect(201)).body as { id: string };
    await db()
      .update(judgeJobs)
      .set({ attempts: 3, leaseExpiresAt: sql`now() - interval '1 second'` })
      .where(eq(judgeJobs.submissionId, sent.id));
    await judge().post('/claim').expect(204);
    expect(await failExhaustedJobs(db())).toBe(1);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, sent.id));
    expect(row).toMatchObject({ status: 'DONE', verdict: 'JUDGE_ERROR' });
    expect(await db().$count(judgeJobs, eq(judgeJobs.submissionId, sent.id))).toBe(0);
  });

  test('people see only their own submissions', async () => {
    const owner = await signUp();
    const other = await signUp();
    const q = await makeQuestion((await signUp()).id);
    const sent = (await submit(owner.cookie, { questionId: q.id }).expect(201)).body as {
      id: string;
    };
    await request(app)
      .get(`/api/v1/submissions/${sent.id}`)
      .set('Cookie', other.cookie)
      .expect(404);
    const mine = (
      await request(app).get('/api/v1/submissions').set('Cookie', owner.cookie).expect(200)
    ).body as {
      submissions: { id: string }[];
    };
    expect(mine.submissions.map((s) => s.id)).toEqual([sent.id]);
    const theirs = (
      await request(app).get('/api/v1/submissions').set('Cookie', other.cookie).expect(200)
    ).body as { submissions: unknown[] };
    expect(theirs.submissions).toEqual([]);
    await emptyQueue();
  });
});
