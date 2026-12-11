import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import {
  judgeJobs,
  mcqOptions,
  questions,
  submissions,
  tests,
  users,
} from '../../src/db/schema/index.js';
import { loadStarterSet, starterSet } from '../../src/seed/index.js';
import { testOrigin, useTestApp } from '../support/test-app.js';

describe('loading the starter set (task 3.9)', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;

  async function signUp() {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `192.0.2.${Math.floor(Math.random() * 250) + 1}`)
      .send({
        username: `l${tag}`,
        email: `l${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    return userSchema.parse(res.body);
  }

  test('only an admin can load it', async () => {
    const person = await signUp();
    await expect(loadStarterSet(db(), person.id)).rejects.toThrow('admin');
  });

  test('publishes every question once and queues the references', async () => {
    const admin = await signUp();
    await db().update(users).set({ role: 'ADMIN' }).where(eq(users.id, admin.id));
    const total = starterSet.coding.length + starterSet.mcqs.length;

    const first = await loadStarterSet(db(), admin.id);
    expect(first.added).toHaveLength(total);
    expect(await db().$count(questions, eq(questions.status, 'PUBLISHED'))).toBe(total);
    expect(await db().$count(mcqOptions)).toBe(
      starterSet.mcqs.reduce((n, q) => n + q.options.length, 0),
    );
    expect(await db().$count(tests)).toBe(
      starterSet.coding.reduce((n, q) => n + q.samples.length + q.hidden.length, 0),
    );
    expect(await db().$count(submissions, sql`${submissions.purpose} = 'REFERENCE'`)).toBe(
      starterSet.coding.length,
    );
    expect(await db().$count(judgeJobs)).toBe(starterSet.coding.length);

    const list = await request(app).get('/api/v1/questions?difficulty=HARD').expect(200);
    expect((list.body as { total: number }).total).toBeGreaterThanOrEqual(6);
    await request(app).get('/api/v1/questions/trapping-rain-water').expect(200);

    const again = await loadStarterSet(db(), admin.id);
    expect(again).toEqual({ added: [], skipped: first.added });
    expect(await db().$count(questions)).toBe(total);
  });
});
