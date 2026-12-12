import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  attempts,
  eventQuestions,
  events,
  questions,
  submissions,
  userEmails,
  users,
} from '../../src/db/schema/index.js';
import { createSession } from '../../src/modules/auth/sessions.js';
import { loadStarterSet } from '../../src/seed/index.js';
import { testOrigin, useTestApp } from '../support/test-app.js';
import { pool, summary, timed, type Sample } from './measure.js';

/**
 * NFR-1 and NFR-3 from docs/prd.md, plus the contest-start test from
 * docs/testing.md section 6, against a real HTTP server and PostgreSQL.
 * The budgets are for production; CI runners are slower, so passing here is
 * a floor, not the final check, which runs on a copy of production.
 */
const PEOPLE = Number(process.env.LOAD_PEOPLE ?? 500);
const QUESTIONS = 10;
const READERS = Number(process.env.LOAD_READERS ?? 100);
const hour = 3_600_000;
const report: Record<string, ReturnType<typeof summary>> = {};

describe('load (NFR-1, NFR-3, contest start)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;
  let base = '';
  let close: () => void = () => undefined;
  let ip = 0;

  const headers = (cookie?: string) => ({
    Origin: testOrigin,
    'Content-Type': 'application/json',
    'X-Forwarded-For': `198.51.${Math.floor(++ip / 250) % 250}.${(ip % 250) + 1}`,
    ...(cookie && { Cookie: `__Host-session=${cookie}` }),
  });
  const get = (path: string, cookie?: string) =>
    fetch(`${base}/api/v1${path}`, { headers: headers(cookie) });
  const post = (path: string, body: unknown, cookie?: string, extra: object = {}) =>
    fetch(`${base}/api/v1${path}`, {
      method: 'POST',
      headers: { ...headers(cookie), ...extra },
      body: JSON.stringify(body),
    });

  /** People made straight in the database: Argon2 sign-ups would time the hashing, not us. */
  async function people(n: number, tag: string) {
    const rows = await db
      .insert(users)
      .values(Array.from({ length: n }, (_, i) => ({ username: `${tag}${i}` })))
      .returning({ id: users.id });
    await db.insert(userEmails).values(
      rows.map((r, i) => ({
        userId: r.id,
        email: `${tag}${i}@load.test`,
        isPrimary: true,
        verifiedAt: new Date(),
      })),
    );
    return Promise.all(
      rows.map(async (r) => ({ id: r.id, cookie: await createSession(db, r.id) })),
    );
  }

  let slug = '';
  let eventId = '';
  let questionIds: string[] = [];
  const entrants: { id: string; cookie: string; attemptId: string }[] = [];

  beforeAll(async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();

    // A published contest with 10 ready questions from the starter set.
    const [author] = await people(1, `a${randomUUID().slice(0, 6)}`);
    await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, author!.id));
    await loadStarterSet(db, author!.id);
    const qs = await db
      .select({ id: questions.id, revision: questions.revision })
      .from(questions)
      .where(and(eq(questions.type, 'CODING'), eq(questions.status, 'PUBLISHED')))
      .limit(QUESTIONS);
    expect(qs).toHaveLength(QUESTIONS);
    questionIds = qs.map((q) => q.id);
    const [e] = await db
      .insert(events)
      .values({
        kind: 'WEEKLY',
        slug: `load-${randomUUID().slice(0, 8)}`,
        title: 'Load cup',
        status: 'PUBLISHED',
        scoring: 'PENALTY',
        startsAt: new Date(Date.now() + hour),
        endsAt: new Date(Date.now() + 3 * hour),
      })
      .returning();
    slug = e!.slug;
    eventId = e!.id;
    await db
      .insert(eventQuestions)
      .values(qs.map((q, i) => ({ eventId, questionId: q.id, position: i + 1, points: 100 })));

    // Everyone registers through the API, as they would before the start.
    const crowd = await people(PEOPLE, `l${randomUUID().slice(0, 6)}`);
    await pool(crowd, 20, async (p) => {
      const res = await post(`/contests/${slug}/registration`, {}, p.cookie);
      expect(res.status).toBe(200);
      const { attemptId } = (await res.json()) as { attemptId: string };
      entrants.push({ ...p, attemptId });
    });
    await db
      .update(events)
      .set({ startsAt: new Date(Date.now() - 60_000) })
      .where(eq(events.id, eventId));
    await db.update(attempts).set({ startedAt: new Date() }).where(eq(attempts.eventId, eventId));

    // A busy contest's history: 1 to 3 Submits per person per question.
    const rows: (typeof submissions.$inferInsert)[] = [];
    for (const p of entrants)
      qs.forEach((q, i) => {
        const tries = (p.id.charCodeAt(5) + i) % 4;
        for (let t = 0; t < tries; t++)
          rows.push({
            userId: p.id,
            questionId: q.id,
            attemptId: p.attemptId,
            purpose: 'CONTEST',
            mode: 'SUBMIT',
            language: 'PYTHON',
            code: 'def add(a, b):\n    return a + b\n',
            idempotencyKey: randomUUID(),
            status: 'DONE',
            verdict: t === tries - 1 && i % 3 !== 0 ? 'ACCEPTED' : 'WRONG_ANSWER',
            testsTotal: 2,
            revision: q.revision,
            receivedAt: new Date(Date.now() - 50_000 + t * 1000 + i * 100),
          });
      });
    for (let i = 0; i < rows.length; i += 1000)
      await db.insert(submissions).values(rows.slice(i, i + 1000));
  });

  afterAll(() => {
    close();
    // The numbers, for the CI log and docs/testing.md.
    const lines = Object.entries(report).map(
      ([name, r]) =>
        `${name.padEnd(22)} n=${r.count} errors=${r.errors} p50=${r.p50}ms p95=${r.p95}ms max=${r.max}ms`,
    );
    process.stderr.write(`\nLoad results\n${lines.join('\n')}\n`);
  });

  test('contest start: everyone opens the questions within 5 s; p95 under 1 s', async () => {
    const samples: Sample[] = [];
    const started = performance.now();
    await pool(entrants, 100, async (p) => {
      samples.push(await timed(() => get(`/contests/${slug}/questions`, p.cookie)));
    });
    const s = (report['contest start'] = summary(samples));
    expect(s.errors).toBe(0);
    expect(performance.now() - started).toBeLessThan(5_000 * Math.max(1, PEOPLE / 500));
    expect(s.p95).toBeLessThan(1_000);
  });

  test(`leaderboard with ${PEOPLE} people and ${QUESTIONS} questions, ${READERS} readers (NFR-3)`, async () => {
    const samples: Sample[] = [];
    const reads = Array.from({ length: READERS * 5 }, (_, i) => entrants[i % entrants.length]!);
    await pool(reads, READERS, async (p) => {
      samples.push(await timed(() => get(`/contests/${slug}/leaderboard`, p.cookie)));
    });
    const s = (report['leaderboard (NFR-3)'] = summary(samples));
    expect(s.errors).toBe(0);
    expect(s.p95).toBeLessThan(500);
  });

  test('accepting a submission with 30 people sending (NFR-1)', async () => {
    const thirty = entrants.slice(0, 30);
    const sends = thirty.flatMap((p) => questionIds.slice(0, 5).map((q) => ({ p, q })));
    const samples: Sample[] = [];
    await pool(sends, 30, async ({ p, q }) => {
      samples.push(
        await timed(() =>
          post(
            '/submissions',
            {
              questionId: q,
              attemptId: p.attemptId,
              mode: 'SUBMIT',
              language: 'PYTHON',
              code: 'def add(a, b):\n    return a + b\n',
            },
            p.cookie,
            { 'Idempotency-Key': randomUUID() },
          ),
        ),
      );
    });
    const s = (report['submit (NFR-1)'] = summary(samples));
    expect(s.errors).toBe(0);
    expect(s.p95).toBeLessThan(300);
  });
});
