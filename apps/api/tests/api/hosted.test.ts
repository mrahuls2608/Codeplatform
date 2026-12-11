import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { submissionSchema } from '../../src/contracts/submissions.js';
import {
  judgeJobs,
  judges,
  questions,
  solves,
  submissions,
  users,
} from '../../src/db/schema/index.js';
import {
  addJudge,
  HOSTED_JUDGE_ID,
  judge0Runner,
  parseLanguageIds,
  runHostedBackup,
} from '../../src/modules/submissions/index.js';
import { loadStarterSet, slugOf, starterSet } from '../../src/seed/index.js';
import { hasTools } from '../harness/run-program.js';
import { silentLogger, testOrigin, useTestApp } from '../support/test-app.js';

/**
 * A small stand-in for the Judge0 API that really runs Python 3 (id 71), so the
 * whole path is checked: harness program, marker, decoding and comparing.
 */
function fakeJudge0() {
  const seen: { token: string | undefined; languageId: number }[] = [];
  let failNext = false;
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      void (async () => {
        if (failNext) {
          failNext = false;
          res.writeHead(503).end();
          return;
        }
        const input = JSON.parse(body) as {
          language_id: number;
          source_code: string;
          stdin: string;
        };
        seen.push({
          token: req.headers['x-auth-token'] as string | undefined,
          languageId: input.language_id,
        });
        const dir = await mkdtemp(path.join(tmpdir(), 'cp-judge0-'));
        const file = path.join(dir, 'main.py');
        await writeFile(file, Buffer.from(input.source_code, 'base64'));
        const started = Date.now();
        const out = await new Promise<{ code: number; stdout: Buffer; stderr: Buffer }>(
          (resolve) => {
            const child = execFile(
              'python3',
              [file],
              { encoding: 'buffer', timeout: 10_000 },
              (error, stdout, stderr) =>
                resolve({ code: error ? 1 : 0, stdout: stdout, stderr: stderr }),
            );
            child.stdin?.end(Buffer.from(input.stdin, 'base64'));
          },
        );
        await rm(dir, { recursive: true, force: true });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: { id: out.code === 0 ? 3 : 11 },
            stdout: out.stdout.toString('base64'),
            stderr: out.stderr.length ? out.stderr.toString('base64') : null,
            compile_output: null,
            time: ((Date.now() - started) / 1000).toFixed(3),
            memory: 9000,
          }),
        );
      })();
    });
  });
  return {
    seen,
    failOnce: () => (failNext = true),
    start: () =>
      new Promise<string>((resolve) =>
        server.listen(0, '127.0.0.1', () =>
          resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`),
        ),
      ),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const python = await hasTools('PYTHON');

describe.skipIf(!python)('hosted backup runner (task 4.6, D-06)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;
  const judge0 = fakeJudge0();
  let runner: ReturnType<typeof judge0Runner>;
  const seed = starterSet.coding[0]!;
  let questionId = '';

  async function signUp() {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.51.100.${Math.floor(Math.random() * 250) + 1}`)
      .send({
        username: `h${tag}`,
        email: `h${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    return {
      user: userSchema.parse(res.body),
      cookie: res.headers['set-cookie'] as unknown as string[],
    };
  }

  async function submit(cookie: string[], code: string, mode: 'RUN' | 'SUBMIT' = 'SUBMIT') {
    const res = await request(app)
      .post('/api/v1/submissions')
      .set('Origin', testOrigin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ questionId, attemptId: null, reference: false, mode, language: 'PYTHON', code })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  const view = async (cookie: string[], id: string) =>
    submissionSchema.parse(
      (await request(app).get(`/api/v1/submissions/${id}`).set('Cookie', cookie).expect(200)).body,
    );

  beforeAll(async () => {
    runner = judge0Runner({
      url: await judge0.start(),
      key: 'token-1',
      languageIds: parseLanguageIds(undefined),
    });
    const { user } = await signUp();
    await db().update(users).set({ role: 'ADMIN' }).where(eq(users.id, user.id));
    await loadStarterSet(db(), user.id);
    const [q] = await db()
      .select()
      .from(questions)
      .where(eq(questions.slug, slugOf(seed.title)));
    questionId = q!.id;
  });
  afterAll(() => judge0.stop());

  test('judges practice Submits and Runs, and leaves reference jobs for our judge', async () => {
    const { user, cookie } = await signUp();
    const right = await submit(cookie, seed.python);
    const wrong = await submit(cookie, seed.python.replace('return best', 'return best + 1'));
    const run = await submit(cookie, seed.python, 'RUN');

    expect(await runHostedBackup(db(), runner, silentLogger)).toBe(3);

    const accepted = await view(cookie, right);
    expect(accepted).toMatchObject({ status: 'DONE', verdict: 'ACCEPTED' });
    expect(accepted.testsPassed).toBe(seed.samples.length + seed.hidden.length);
    const sample = accepted.tests.find((t) => t.isSample);
    expect(sample?.returned).toBe(seed.solve(...(seed.samples[0] as [number[]])));

    const failed = await view(cookie, wrong);
    expect(failed.verdict).toBe('WRONG_ANSWER');
    // A Submit stops at the first failed test.
    expect(failed.tests).toHaveLength(1);

    const ran = await view(cookie, run);
    expect(ran.verdict).toBe('ACCEPTED');
    expect(ran.tests).toHaveLength(seed.samples.length);

    expect(await db().$count(solves, eq(solves.userId, user.id))).toBe(1);
    // The starter set's REFERENCE jobs are still waiting for our own judge.
    const waiting = await db()
      .select({ purpose: submissions.purpose })
      .from(judgeJobs)
      .innerJoin(submissions, eq(submissions.id, judgeJobs.submissionId));
    expect(waiting.length).toBe(starterSet.coding.length);
    expect(new Set(waiting.map((w) => w.purpose))).toEqual(new Set(['REFERENCE']));
    expect(judge0.seen.every((s) => s.token === 'token-1' && s.languageId === 71)).toBe(true);
  });

  test('waits while one of our judges is online, and stops when turned off', async () => {
    const { cookie } = await signUp();
    const id = await submit(cookie, seed.python);
    await addJudge(db(), 'own-judge', 1);
    await db()
      .update(judges)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(judges.id, 'own-judge'));
    expect(await runHostedBackup(db(), runner, silentLogger)).toBe(0);

    await db().update(judges).set({ enabled: false }).where(eq(judges.id, 'own-judge'));
    await db().update(judges).set({ enabled: false }).where(eq(judges.id, HOSTED_JUDGE_ID));
    expect(await runHostedBackup(db(), runner, silentLogger)).toBe(0);
    expect((await view(cookie, id)).status).toBe('QUEUED');

    await db().update(judges).set({ enabled: true }).where(eq(judges.id, HOSTED_JUDGE_ID));
    expect(await runHostedBackup(db(), runner, silentLogger)).toBe(1);
  });

  test('a service failure puts the job back in the queue with a note', async () => {
    const { cookie } = await signUp();
    const id = await submit(cookie, seed.python);
    judge0.failOnce();
    expect(await runHostedBackup(db(), runner, silentLogger)).toBe(0);
    const [row] = await db().select().from(submissions).where(eq(submissions.id, id));
    expect(row).toMatchObject({ status: 'QUEUED', judgeNote: 'HOSTED_RUNNER_FAILED' });
    const [job] = await db().select().from(judgeJobs).where(eq(judgeJobs.submissionId, id));
    expect(job?.leaseToken).toBeNull();
  });

  test('a language without an id is left for our judge', async () => {
    const pythonless = judge0Runner({
      url: 'http://127.0.0.1:9/',
      key: '',
      languageIds: parseLanguageIds('C:50'),
    });
    const { cookie } = await signUp();
    const id = await submit(cookie, seed.python);
    // Clear the retry wait set by earlier tests' releases.
    await db()
      .update(judgeJobs)
      .set({ availableAt: sql`now()` });
    expect(await runHostedBackup(db(), pythonless, silentLogger)).toBe(0);
    const [row] = await db()
      .select()
      .from(submissions)
      .where(and(eq(submissions.id, id)));
    expect(row?.judgeNote).toBe('HOSTED_LANGUAGE_MISSING');
  });
});

describe('Judge0 language ids', () => {
  test('defaults to Judge0 CE ids, and reads NAME:id pairs', () => {
    expect(parseLanguageIds(undefined)).toMatchObject({ C: 50, PYTHON: 71 });
    expect(parseLanguageIds('PYTHON:92, JAVA:91')).toEqual({ PYTHON: 92, JAVA: 91 });
    expect(() => parseLanguageIds('RUST:73')).toThrow('NAME:id');
  });
});
