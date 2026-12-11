import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import { profileSchema } from '../../src/contracts/account.js';
import { userSchema } from '../../src/contracts/auth.js';
import { claimedJobSchema } from '../../src/contracts/judge.js';
import { submissionListSchema } from '../../src/contracts/submissions.js';
import { systemSchema } from '../../src/contracts/system.js';
import {
  auditLog,
  judgeJobs,
  questions,
  solves,
  submissions,
  tests,
  users,
} from '../../src/db/schema/index.js';
import { addJudge } from '../../src/modules/submissions/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('solves, streaks, rejudge and the judge status', () => {
  // Its own database: claiming takes the next job from the whole queue.
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;

  let ip = 0;
  const nextIp = () => `203.0.113.${(++ip % 250) + 1}`;
  let judgeToken = '';

  beforeAll(async () => {
    judgeToken = await addJudge(db(), 'judge-ops', 1);
  });

  async function signUp() {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp())
      .send({
        username: `o${tag}`,
        email: `o${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    return {
      ...userSchema.parse(res.body),
      cookie: header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!,
    };
  }

  async function signUpAdmin() {
    const admin = await signUp();
    await db().update(users).set({ role: 'ADMIN' }).where(eq(users.id, admin.id));
    return admin;
  }

  async function makeQuestion(authorId: string) {
    const [q] = await db()
      .insert(questions)
      .values({
        authorId,
        type: 'CODING',
        status: 'PUBLISHED',
        slug: `ops-${randomUUID().slice(0, 8)}`,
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
        { questionId: q!.id, position: 2, isSample: false, args: [7, 8], expected: 15 },
      ]);
    return q!;
  }

  async function submit(cookie: string, questionId: string) {
    const res = await request(app)
      .post('/api/v1/submissions')
      .set('Origin', testOrigin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', randomUUID())
      .send({
        mode: 'SUBMIT',
        language: 'PYTHON',
        code: 'def add(a, b):\n    return a + b\n',
        questionId,
      })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  const judge = () => ({
    post: (path: string, body: object = {}) =>
      request(app)
        .post(`/api/v1/internal/judge${path}`)
        .set('Authorization', `Bearer ${judgeToken}`)
        .send(body),
  });

  /** Claims the next job and finishes it with one verdict for every test. */
  async function judgeNext(verdict: 'ACCEPTED' | 'WRONG_ANSWER') {
    const job = claimedJobSchema.parse((await judge().post('/claim').expect(200)).body);
    await judge()
      .post(`/jobs/${job.submissionId}/result`, {
        leaseToken: job.leaseToken,
        verdict,
        timeMs: 10,
        memoryKb: 9000,
        compileOutput: null,
        tests: [1, 2].map((position) => ({ position, verdict, timeMs: 5, memoryKb: 9000 })),
      })
      .expect(204);
    return job.submissionId;
  }

  async function profile(username: string) {
    const res = await request(app).get(`/api/v1/users/${username}`).expect(200);
    return profileSchema.parse(res.body);
  }

  const admin = (cookie: string) => ({
    post: (path: string, body: object) =>
      request(app)
        .post(`/api/v1${path}`)
        .set('Origin', testOrigin)
        .set('Cookie', cookie)
        .send(body),
    patch: (path: string, body: object) =>
      request(app)
        .patch(`/api/v1${path}`)
        .set('Origin', testOrigin)
        .set('Cookie', cookie)
        .send(body),
    get: (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie),
  });

  test('an accepted submit counts one solve and starts a streak (AC-STREAK-1.1)', async () => {
    const person = await signUp();
    const q = await makeQuestion((await signUp()).id);
    await submit(person.cookie, q.id);
    await judgeNext('ACCEPTED');
    await submit(person.cookie, q.id);
    await judgeNext('ACCEPTED');

    const p = await profile(person.username);
    expect(p.solved).toEqual({ total: 1, easy: 1, medium: 0, hard: 0 });
    expect(p.streak).toEqual({ current: 1, best: 1 });
    expect(p).not.toHaveProperty('email');

    const history = await request(app)
      .get('/api/v1/submissions?mode=SUBMIT')
      .set('Cookie', person.cookie)
      .expect(200);
    expect(submissionListSchema.parse(history.body).questions).toEqual([
      { id: q.id, title: q.title, slug: q.slug },
    ]);
  });

  test('a wrong answer is not a solve', async () => {
    const person = await signUp();
    const q = await makeQuestion((await signUp()).id);
    await submit(person.cookie, q.id);
    await judgeNext('WRONG_ANSWER');
    expect((await profile(person.username)).solved.total).toBe(0);
  });

  test('streaks count runs of days, and the current one lives until the day after', async () => {
    const person = await signUp();
    const author = await signUp();
    const days = [1, 2, 3, 10, 11, 12, 13, 14];
    for (const ago of days) {
      const q = await makeQuestion(author.id);
      await db()
        .insert(solves)
        .values({
          userId: person.id,
          questionId: q.id,
          solvedAt: sql`now() - make_interval(days => ${ago})`,
          solvedOn: sql`(now() AT TIME ZONE 'Asia/Kolkata')::date - ${ago}::int`,
        });
    }
    // Yesterday was the last day: the run of 3 still counts.
    expect((await profile(person.username)).streak).toEqual({ current: 3, best: 5 });

    await db()
      .delete(solves)
      .where(
        sql`${solves.userId} = ${person.id} AND ${solves.solvedOn} >= (now() AT TIME ZONE 'Asia/Kolkata')::date - 3`,
      );
    // The last day is now 10 days ago: the current streak is over.
    expect((await profile(person.username)).streak).toEqual({ current: 0, best: 5 });
  });

  test('a rejudge that turns an accept wrong removes the solve and is audited', async () => {
    const person = await signUp();
    const boss = await signUpAdmin();
    const q = await makeQuestion((await signUp()).id);
    const id = await submit(person.cookie, q.id);
    await judgeNext('ACCEPTED');
    const [before] = await db().select().from(submissions).where(eq(submissions.id, id));
    expect((await profile(person.username)).solved.total).toBe(1);

    const res = await admin(boss.cookie)
      .post(`/admin/questions/${q.id}/rejudge`, { reason: 'Tests were too weak' })
      .expect(200);
    expect(res.body).toEqual({ queued: 1 });
    const [queued] = await db().select().from(submissions).where(eq(submissions.id, id));
    expect(queued).toMatchObject({ status: 'QUEUED', verdict: null, judgeNote: 'Rejudged' });
    expect(queued?.receivedAt).toEqual(before?.receivedAt);
    const [job] = await db().select().from(judgeJobs).where(eq(judgeJobs.submissionId, id));
    expect(job?.priority).toBeGreaterThan(0);

    expect(await judgeNext('WRONG_ANSWER')).toBe(id);
    expect((await profile(person.username)).solved.total).toBe(0);

    const [entry] = await db()
      .select()
      .from(auditLog)
      .where(sql`${auditLog.targetId} = ${q.id} AND ${auditLog.action} = 'question.rejudge'`);
    expect(entry).toMatchObject({ actorId: boss.id, reason: 'Tests were too weak' });
  });

  test('a rejudge that turns an older submit accepted moves the solve earlier', async () => {
    const person = await signUp();
    const boss = await signUpAdmin();
    const q = await makeQuestion((await signUp()).id);
    const first = await submit(person.cookie, q.id);
    await judgeNext('WRONG_ANSWER');
    await submit(person.cookie, q.id);
    await judgeNext('ACCEPTED');
    const [later] = await db().select().from(solves).where(eq(solves.userId, person.id));

    await admin(boss.cookie)
      .post(`/admin/submissions/${first}/rejudge`, { reason: 'Checker fixed' })
      .expect(200);
    await judgeNext('ACCEPTED');
    const [now] = await db().select().from(solves).where(eq(solves.userId, person.id));
    const [row] = await db().select().from(submissions).where(eq(submissions.id, first));
    expect(now?.solvedAt).toEqual(row?.receivedAt);
    expect(now!.solvedAt.getTime()).toBeLessThan(later!.solvedAt.getTime());
  });

  test('a submission still in the queue cannot be rejudged', async () => {
    const person = await signUp();
    const boss = await signUpAdmin();
    const q = await makeQuestion((await signUp()).id);
    const id = await submit(person.cookie, q.id);
    const res = await admin(boss.cookie).post(`/admin/submissions/${id}/rejudge`, {
      reason: 'Too soon',
    });
    expect(res.status).toBe(403);
    expect(errorCode(res)).toBe('NOT_ALLOWED');
    await db().delete(judgeJobs);
  });

  test('the system page shows judges and the queue; a turned-off judge is shut out', async () => {
    const boss = await signUpAdmin();
    await db().delete(judgeJobs);
    await judge().post('/claim').expect(204);
    const status = systemSchema.parse(
      (await admin(boss.cookie).get('/admin/system').expect(200)).body,
    );
    expect(status.judges.find((j) => j.id === 'judge-ops')).toMatchObject({
      enabled: true,
      online: true,
    });
    expect(status.queue.waiting).toBe(0);

    const off = await admin(boss.cookie)
      .patch('/admin/system', { judgeId: 'judge-ops', enabled: false, reason: 'Maintenance' })
      .expect(200);
    expect(systemSchema.parse(off.body).judges.find((j) => j.id === 'judge-ops')?.enabled).toBe(
      false,
    );
    expect((await judge().post('/claim')).status).toBe(401);

    const missing = await admin(boss.cookie).patch('/admin/system', {
      judgeId: 'nobody',
      enabled: true,
      reason: 'Typo',
    });
    expect(missing.status).toBe(404);
    await admin(boss.cookie)
      .patch('/admin/system', { judgeId: 'judge-ops', enabled: true, reason: 'Done' })
      .expect(200);
    await judge().post('/claim').expect(204);
  });
});
