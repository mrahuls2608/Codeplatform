import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import {
  hintSchema,
  questionDetailSchema,
  questionListSchema,
  topicListSchema,
} from '../../src/contracts/questions.js';
import { questions, solves, tests } from '../../src/db/schema/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('the question list and question pages', () => {
  // Its own database, so the list holds exactly the questions made here.
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;

  let me = { id: '', cookie: '' };

  async function signUp() {
    const tag = randomUUID().slice(0, 8);
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `203.0.113.${Math.floor(Math.random() * 250) + 1}`)
      .send({
        username: `q${tag}`,
        email: `q${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    return {
      id: userSchema.parse(res.body).id,
      cookie: header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!,
    };
  }

  const signature = {
    name: 'twoSum',
    params: [
      { name: 'nums', type: 'int[]' },
      { name: 'target', type: 'int' },
    ],
    returns: 'int[]',
  };

  async function make(values: Partial<typeof questions.$inferInsert> & { title: string }) {
    const [q] = await db()
      .insert(questions)
      .values({
        authorId: me.id,
        type: 'CODING',
        status: 'PUBLISHED',
        slug: values.title.toLowerCase().replaceAll(' ', '-'),
        difficulty: 'EASY',
        signature,
        statement: 'Find **two** numbers. <script>alert(1)</script>',
        ...values,
      })
      .returning();
    return q!;
  }

  const get = (path: string, cookie?: string) => {
    const req = request(app).get(`/api/v1${path}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  beforeAll(async () => {
    me = await signUp();
    const twoSum = await make({
      title: 'Two Sum',
      topics: ['arrays', 'hash-map'],
      hints: ['Think about what you have seen.', 'A map from value to index.'],
      solution: 'Keep a map.',
    });
    await db()
      .insert(tests)
      .values([
        {
          questionId: twoSum.id,
          position: 1,
          isSample: true,
          args: [[2, 7, 11], 9],
          expected: [0, 1],
          explanation: '2 + 7 = 9',
        },
        {
          questionId: twoSum.id,
          position: 2,
          isSample: false,
          args: [[1, 1], 2],
          expected: [0, 1],
        },
      ]);
    await make({ title: 'Merge Intervals', difficulty: 'MEDIUM', topics: ['arrays', 'sorting'] });
    await make({ title: 'Word Ladder', difficulty: 'HARD', topics: ['graphs'] });
    await make({ title: 'Secret Draft', status: 'DRAFT', slug: null, topics: ['graphs'] });
    await make({ title: 'Old One', status: 'ARCHIVED', topics: ['graphs'] });
    await make({ title: 'Quiz', type: 'MCQ', topics: ['graphs'] });
    await db().insert(solves).values({
      userId: me.id,
      questionId: twoSum.id,
      solvedAt: new Date(),
      solvedOn: '2026-12-01',
    });
  });

  test('lists only published coding questions (AC-PRAC-1.1)', async () => {
    const list = questionListSchema.parse((await get('/questions').expect(200)).body);
    expect(list.questions.map((q) => q.title)).toEqual([
      'Two Sum',
      'Merge Intervals',
      'Word Ladder',
    ]);
    expect(list.total).toBe(3);
    // Guests see no solved marks.
    expect(list.questions.every((q) => q.solved === null)).toBe(true);
  });

  test('filters combine (AC-PRAC-1.2)', async () => {
    const titles = async (query: string, cookie?: string) =>
      questionListSchema
        .parse((await get(`/questions?${query}`, cookie).expect(200)).body)
        .questions.map((q) => q.title);
    expect(await titles('topic=arrays')).toEqual(['Two Sum', 'Merge Intervals']);
    expect(await titles('topic=arrays&difficulty=MEDIUM')).toEqual(['Merge Intervals']);
    expect(await titles('q=two')).toEqual(['Two Sum']);
    expect(await titles('q=%25')).toEqual([]);
    expect(await titles('solved=yes', me.cookie)).toEqual(['Two Sum']);
    expect(await titles('solved=no&topic=arrays', me.cookie)).toEqual(['Merge Intervals']);
    expect(await titles('topic=graphs')).toEqual(['Word Ladder']);
    expect(errorCode(await get('/questions?difficulty=EPIC').expect(400))).toBe(
      'VALIDATION_FAILED',
    );
  });

  test('marks solved questions for the person signed in', async () => {
    const list = questionListSchema.parse((await get('/questions', me.cookie).expect(200)).body);
    expect(list.questions.map((q) => q.solved)).toEqual([true, false, false]);
  });

  test('topics count published coding questions only', async () => {
    const { topics } = topicListSchema.parse((await get('/topics').expect(200)).body);
    expect(topics).toEqual([
      { topic: 'arrays', count: 2 },
      { topic: 'graphs', count: 1 },
      { topic: 'hash-map', count: 1 },
      { topic: 'sorting', count: 1 },
    ]);
  });

  test('a question shows samples, limits and starter code in all six languages (PRAC-2)', async () => {
    const q = questionDetailSchema.parse((await get('/questions/two-sum').expect(200)).body);
    expect(q.samples).toEqual([
      { args: [[2, 7, 11], 9], expected: [0, 1], explanation: '2 + 7 = 9' },
    ]);
    expect(Object.keys(q.starterCode).sort()).toEqual([
      'C',
      'CPP',
      'JAVA',
      'JAVASCRIPT',
      'PYTHON',
      'TYPESCRIPT',
    ]);
    expect(q.starterCode.PYTHON).toContain('def two_sum(');
    expect(q).toMatchObject({ hintCount: 2, hasSolution: true, solved: null });
    // The statement comes back as written; the page shows it as text (AC-PRAC-2.2).
    expect(q.statement).toContain('<script>');
    // Hidden tests never appear.
    expect(JSON.stringify(q)).not.toContain('[1,1]');
  });

  test('drafts, archived and MCQ questions are not found (AC-PRAC-1.1)', async () => {
    for (const slug of ['old-one', 'quiz', 'no-such-thing', 'BAD SLUG'])
      expect(errorCode(await get(`/questions/${encodeURIComponent(slug)}`).expect(404))).toBe(
        'NOT_FOUND',
      );
  });

  test('hints come one at a time and need a signed-in person', async () => {
    expect(errorCode(await get('/questions/two-sum/hints/1').expect(401))).toBe('NOT_SIGNED_IN');
    const hint = hintSchema.parse(
      (await get('/questions/two-sum/hints/2', me.cookie).expect(200)).body,
    );
    expect(hint).toEqual({ number: 2, of: 2, text: 'A map from value to index.' });
    await get('/questions/two-sum/hints/3', me.cookie).expect(404);
    expect((await get('/questions/two-sum/solution', me.cookie).expect(200)).body).toEqual({
      text: 'Keep a map.',
    });
    await get('/questions/merge-intervals/solution', me.cookie).expect(404);
  });
});
