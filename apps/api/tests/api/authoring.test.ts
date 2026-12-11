import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { zipSync, strToU8 } from 'fflate';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import { authoredQuestionSchema } from '../../src/contracts/authoring.js';
import { auditLog, submissions, userEmails, users } from '../../src/db/schema/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('writing, reviewing and publishing questions', () => {
  const { app, database } = useTestApp({ ownDatabase: true });
  const db = () => database.db;

  let ip = 0;
  const call = (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    cookie?: string,
  ) => {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.18.0.${(++ip % 250) + 1}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  async function person(role: 'USER' | 'REVIEWER' | 'ADMIN' = 'USER', verified = true) {
    const tag = randomUUID().slice(0, 8);
    const res = await call('post', '/auth/register')
      .send({
        username: `w${tag}`,
        email: `w${tag}@example.com`,
        password: 'violet-tram-harbour-42',
      })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    const cookie = header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    if (role !== 'USER') await db().update(users).set({ role }).where(eq(users.id, id));
    if (verified)
      await db()
        .update(userEmails)
        .set({ verifiedAt: new Date() })
        .where(eq(userEmails.userId, id));
    return { id, cookie };
  }

  let author = { id: '', cookie: '' };
  let reviewer = { id: '', cookie: '' };
  let admin = { id: '', cookie: '' };
  beforeAll(async () => {
    [author, reviewer, admin] = await Promise.all([person(), person('REVIEWER'), person('ADMIN')]);
  });

  const parse = (res: { body: unknown }) => authoredQuestionSchema.parse(res.body);

  /** Pretends the judge accepted a reference solution on the current revision. */
  async function acceptReference(questionId: string, userId: string, revision: number) {
    await db().insert(submissions).values({
      userId,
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
      revision,
    });
  }

  async function readyCodingQuestion(owner = author) {
    const draft = parse(
      await call('post', '/authoring/questions', owner.cookie)
        .send({ type: 'CODING', title: 'Add Two Numbers' })
        .expect(201),
    );
    await call('patch', `/authoring/questions/${draft.id}`, owner.cookie)
      .send({
        statement: 'Return the sum of **a** and **b**. Both fit in 32 bits.',
        difficulty: 'EASY',
        topics: ['math'],
        signature: {
          name: 'add',
          params: [
            { name: 'a', type: 'int' },
            { name: 'b', type: 'int' },
          ],
          returns: 'long',
        },
        hints: ['Add them.'],
      })
      .expect(200);
    for (const [isSample, args, expected] of [
      [true, [1, 2], '3'],
      [false, [2147483647, 1], '2147483648'],
      [false, [-5, 5], '0'],
    ] as const)
      await call('post', `/authoring/questions/${draft.id}/tests`, owner.cookie)
        .send({ isSample, args, expected })
        .expect(201);
    return parse(await call('get', `/authoring/questions/${draft.id}`, owner.cookie).expect(200));
  }

  test('only verified people start drafts (REQ-1)', async () => {
    const unverified = await person('USER', false);
    const res = await call('post', '/authoring/questions', unverified.cookie)
      .send({ type: 'CODING', title: 'Nope' })
      .expect(403);
    expect(errorCode(res)).toBe('EMAIL_NOT_VERIFIED');
  });

  test('tests are checked against the function, and change the revision', async () => {
    const q = await readyCodingQuestion();
    expect(q.tests.map((t) => t.position)).toEqual([1, 2, 3]);
    const wrongType = await call('post', `/authoring/questions/${q.id}/tests`, author.cookie)
      .send({ isSample: false, args: ['1', 2], expected: '3' })
      .expect(400);
    expect(errorCode(wrongType)).toBe('VALIDATION_FAILED');
    // A signature the tests no longer fit is refused.
    await call('patch', `/authoring/questions/${q.id}`, author.cookie)
      .send({
        signature: { name: 'add', params: [{ name: 'a', type: 'string' }], returns: 'long' },
      })
      .expect(400);
    const before = q.revision;
    const after = parse(
      await call(
        'delete',
        `/authoring/questions/${q.id}/tests/${q.tests[1]!.id}`,
        author.cookie,
      ).expect(200),
    );
    expect(after.tests.map((t) => t.position)).toEqual([1, 2]);
    expect(after.revision).toBe(before + 1);
  });

  test('proposing needs every part, including an accepted reference solution', async () => {
    const q = await readyCodingQuestion();
    expect(q.missing).toEqual(['A reference solution accepted on the current tests']);
    const refused = await call(
      'post',
      `/authoring/questions/${q.id}/propose`,
      author.cookie,
    ).expect(403);
    expect(errorCode(refused)).toBe('NOT_ALLOWED');

    // An accepted solution on an older revision doesn't count.
    await acceptReference(q.id, author.id, q.revision - 1);
    expect(
      parse(await call('get', `/authoring/questions/${q.id}`, author.cookie)).referenceAccepted,
    ).toBe(false);
    await acceptReference(q.id, author.id, q.revision);
    const proposed = parse(
      await call('post', `/authoring/questions/${q.id}/propose`, author.cookie).expect(200),
    );
    expect(proposed.status).toBe('SUBMITTED');
    // Locked while waiting.
    await call('patch', `/authoring/questions/${q.id}`, author.cookie)
      .send({ title: 'Changed' })
      .expect(403);
  });

  test('a reviewer asks for changes, then approves, which publishes it (REQ-2)', async () => {
    const q = await readyCodingQuestion();
    await acceptReference(q.id, author.id, q.revision);
    await call('post', `/authoring/questions/${q.id}/propose`, author.cookie).expect(200);

    const queue = await call('get', '/review/questions', reviewer.cookie).expect(200);
    expect((queue.body as { questions: { id: string }[] }).questions.map((x) => x.id)).toContain(
      q.id,
    );
    // Plain users can't review.
    await call('get', '/review/questions', author.cookie).expect(403);

    const back = parse(
      await call('post', `/review/questions/${q.id}/decision`, reviewer.cookie)
        .send({ decision: 'CHANGES_REQUESTED', comment: 'Explain overflow.' })
        .expect(200),
    );
    expect(back.status).toBe('CHANGES_REQUESTED');
    await call('patch', `/authoring/questions/${q.id}`, author.cookie)
      .send({ statement: 'Return a + b. The sum can be larger than 32 bits, so return a long.' })
      .expect(200);
    await call('post', `/authoring/questions/${q.id}/propose`, author.cookie).expect(200);

    const published = parse(
      await call('post', `/review/questions/${q.id}/decision`, reviewer.cookie)
        .send({ decision: 'APPROVED', comment: 'Looks good.' })
        .expect(200),
    );
    expect(published.status).toBe('PUBLISHED');
    expect(published.slug).toMatch(/^add-two-numbers(-\d+)?$/);
    expect(published.reviews.map((r) => r.decision)).toEqual(['CHANGES_REQUESTED', 'APPROVED']);
    await call('get', `/questions/${published.slug}`).expect(200);

    const log = await db().select().from(auditLog).where(eq(auditLog.targetId, q.id));
    expect(log.map((e) => e.action).sort()).toEqual([
      'question.approved',
      'question.changes-requested',
    ]);
  });

  test('nobody reviews their own question', async () => {
    const q = await readyCodingQuestion(reviewer);
    await acceptReference(q.id, reviewer.id, q.revision);
    await call('post', `/authoring/questions/${q.id}/propose`, reviewer.cookie).expect(200);
    const queue = await call('get', '/review/questions', reviewer.cookie).expect(200);
    expect(
      (queue.body as { questions: { id: string }[] }).questions.map((x) => x.id),
    ).not.toContain(q.id);
    await call('post', `/review/questions/${q.id}/decision`, reviewer.cookie)
      .send({ decision: 'APPROVED', comment: 'Mine.' })
      .expect(403);
  });

  test('admins publish and archive platform questions; archived leaves the list (AC-ADMIN-1.1)', async () => {
    const q = await readyCodingQuestion(admin);
    await acceptReference(q.id, admin.id, q.revision);
    const published = parse(
      await call('post', `/admin/questions/${q.id}/publish`, admin.cookie)
        .send({ reason: 'Starter set' })
        .expect(200),
    );
    expect(published.status).toBe('PUBLISHED');
    // Admins can still correct a published question; the revision moves on.
    const fixed = parse(
      await call('patch', `/authoring/questions/${q.id}`, admin.cookie)
        .send({ timeLimitMs: 3000 })
        .expect(200),
    );
    expect(fixed.revision).toBe(published.revision + 1);
    const archived = parse(
      await call('post', `/admin/questions/${q.id}/archive`, admin.cookie)
        .send({ reason: 'Duplicate' })
        .expect(200),
    );
    expect(archived.status).toBe('ARCHIVED');
    await call('get', `/questions/${published.slug}`).expect(404);
    await call('post', `/admin/questions/${q.id}/publish`, reviewer.cookie)
      .send({ reason: 'x y z' })
      .expect(403);
  });

  test('MCQs need options with a correct one, and an explanation', async () => {
    const q = parse(
      await call('post', '/authoring/questions', author.cookie)
        .send({ type: 'MCQ', title: 'Big O of binary search' })
        .expect(201),
    );
    expect(q.signature).toBeNull();
    const none = await call('put', `/authoring/questions/${q.id}/options`, author.cookie)
      .send({
        options: [
          { body: 'O(n)', isCorrect: false },
          { body: 'O(1)', isCorrect: false },
        ],
      })
      .expect(400);
    expect(errorCode(none)).toBe('VALIDATION_FAILED');
    await call('put', `/authoring/questions/${q.id}/options`, author.cookie)
      .send({
        options: [
          { body: 'O(n)', isCorrect: false },
          { body: 'O(log n)', isCorrect: true },
        ],
      })
      .expect(200);
    const done = parse(
      await call('patch', `/authoring/questions/${q.id}`, author.cookie)
        .send({
          statement: 'How long does binary search take on n sorted items?',
          difficulty: 'EASY',
          topics: ['binary-search'],
          solution: 'It halves the range each step.',
        })
        .expect(200),
    );
    expect(done.missing).toEqual([]);
    expect(done.options.find((o) => o.isCorrect)?.body).toBe('O(log n)');
  });

  test('a ZIP of tests is checked, and added only when it is not a dry run', async () => {
    const q = await readyCodingQuestion();
    const zip = Buffer.from(
      zipSync({
        'tests/01.in.json': strToU8('[3, 4]'),
        'tests/01.out.json': strToU8('"7"'),
        'tests/2.in.json': strToU8('[10, 10]'),
        'tests/2.out.json': strToU8('"20"'),
      }),
    );
    const dry = await call(
      'post',
      `/authoring/questions/${q.id}/tests/import?dryRun=true`,
      author.cookie,
    )
      .set('Content-Type', 'application/zip')
      .send(zip)
      .expect(200);
    expect(dry.body).toEqual({ added: 2, dryRun: true });
    expect(
      parse(await call('get', `/authoring/questions/${q.id}`, author.cookie)).tests,
    ).toHaveLength(3);
    await call('post', `/authoring/questions/${q.id}/tests/import`, author.cookie)
      .set('Content-Type', 'application/zip')
      .send(zip)
      .expect(200);
    const after = parse(await call('get', `/authoring/questions/${q.id}`, author.cookie));
    expect(after.tests.slice(3).map((t) => [t.position, t.isSample, t.args])).toEqual([
      [4, false, [3, 4]],
      [5, false, [10, 10]],
    ]);

    const bad = Buffer.from(
      zipSync({ '01.in.json': strToU8('["x", 1]'), '01.out.json': strToU8('"1"') }),
    );
    const refused = await call('post', `/authoring/questions/${q.id}/tests/import`, author.cookie)
      .set('Content-Type', 'application/zip')
      .send(bad)
      .expect(400);
    expect(JSON.stringify(refused.body)).toContain('01:');
    await call('post', `/authoring/questions/${q.id}/tests/import`, author.cookie)
      .set('Content-Type', 'application/zip')
      .send(Buffer.from('not a zip'))
      .expect(400);
  });

  test('other people can’t see or change your drafts, and drafts can be deleted', async () => {
    const q = await readyCodingQuestion();
    const stranger = await person();
    await call('get', `/authoring/questions/${q.id}`, stranger.cookie).expect(404);
    await call('patch', `/authoring/questions/${q.id}`, stranger.cookie)
      .send({ title: 'Mine now' })
      .expect(404);
    // Reviewers don't see drafts either.
    await call('get', `/review/questions/${q.id}`, reviewer.cookie).expect(404);
    await call('delete', `/authoring/questions/${q.id}`, author.cookie).expect(204);
    await call('get', `/authoring/questions/${q.id}`, author.cookie).expect(404);
  });
});
