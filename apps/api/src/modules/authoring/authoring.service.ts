import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, max, ne, sql } from 'drizzle-orm';
import { unzipSync } from 'fflate';
import type { z } from 'zod';
import type {
  authoredQuestionSchema,
  authoredSummarySchema,
  createQuestionBodySchema,
  decisionBodySchema,
  optionsBodySchema,
  testBodySchema,
  updateQuestionBodySchema,
  updateTestBodySchema,
} from '../../contracts/authoring.js';
import type { Database, Transaction } from '../../db/client.js';
import {
  eventQuestions,
  events,
  mcqOptions,
  questionReviews,
  questions,
  submissions,
  tests,
  users,
  workspaces,
} from '../../db/schema/index.js';
import { argsProblem, signatureSchema, valueProblem, type Signature } from '../../harness/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../admin/index.js';
import type { SessionUser } from '../auth/index.js';
import { roleIn } from '../workspaces/workspaces.service.js';

type Question = typeof questions.$inferSelect;
type Db = Database | Transaction;

const MAX_TESTS = 200;
const notFound = () => new AppError('NOT_FOUND', "This question doesn't exist.");

/** Authors edit their own drafts and questions sent back for changes; admins edit any platform question. */
const AUTHOR_EDITABLE = new Set<Question['status']>(['DRAFT', 'CHANGES_REQUESTED']);

/** A person's role in the account that owns a workspace question; null for platform questions. */
type WorkspaceRole = 'OWNER' | 'RECRUITER' | 'VIEWER' | null;

async function workspaceRole(db: Db, user: SessionUser, q: Question): Promise<WorkspaceRole> {
  if (!q.workspaceId) return null;
  return (await roleIn(db, user.id, q.workspaceId))?.role ?? null;
}

/**
 * Authors edit their own drafts and questions sent back for changes; admins edit any
 * platform question. A contest or company question belongs to its account: owners and
 * recruiters edit it until an event using it starts (CON-5).
 */
export function canEdit(
  user: SessionUser,
  q: Question,
  role: WorkspaceRole = null,
  locked = false,
): boolean {
  if (q.status === 'ARCHIVED') return false;
  if (q.workspaceId) return (role === 'OWNER' || role === 'RECRUITER') && !locked;
  if (user.role === 'ADMIN') return true;
  return q.authorId === user.id && AUTHOR_EDITABLE.has(q.status);
}

/** Another organization's question is a 404 (AC-CON-2.1); reviewers and admins don't see them. */
function canView(user: SessionUser, q: Question, role: WorkspaceRole = null): boolean {
  if (q.workspaceId) return role !== null;
  return (
    q.authorId === user.id ||
    user.role === 'ADMIN' ||
    (user.role === 'REVIEWER' && q.status !== 'DRAFT')
  );
}

/** A question in a published event that has started is locked (CON-5). */
async function lockedByEvent(db: Db, questionId: string): Promise<boolean> {
  const n = await db.$count(
    eventQuestions,
    and(
      eq(eventQuestions.questionId, questionId),
      sql`EXISTS (SELECT 1 FROM ${events} WHERE ${events.id} = ${eventQuestions.eventId}
        AND ${events.status} = 'PUBLISHED' AND ${events.startsAt} <= now())`,
    ),
  );
  return n > 0;
}

async function load(db: Db, id: string, lock = false) {
  const query = db.select().from(questions).where(eq(questions.id, id));
  const [q] = lock ? await query.for('update') : await query;
  return q;
}

async function viewable(db: Db, user: SessionUser, id: string) {
  const q = await load(db, id);
  if (!q || !canView(user, q, await workspaceRole(db, user, q))) throw notFound();
  return q;
}

async function editable(db: Db, user: SessionUser, id: string) {
  const q = await load(db, id, true);
  const role = q ? await workspaceRole(db, user, q) : null;
  if (!q || !canView(user, q, role)) throw notFound();
  const locked = q.workspaceId !== null && (await lockedByEvent(db, q.id));
  if (!canEdit(user, q, role, locked))
    throw new AppError(
      'NOT_ALLOWED',
      locked
        ? 'This question is in an event that has started, so it is locked.'
        : q.status === 'SUBMITTED'
          ? 'This question is waiting for review, so it can’t be changed now.'
          : 'You can’t change this question.',
    );
  return q;
}

/** Tests, limits, comparison and signature change what a correct answer is. */
async function bumpRevision(db: Db, id: string) {
  await db
    .update(questions)
    .set({ revision: sql`${questions.revision} + 1` })
    .where(eq(questions.id, id));
}

const signatureOf = (q: Question): Signature | null =>
  q.signature ? signatureSchema.parse(q.signature) : null;

function testProblem(signature: Signature | null, args: unknown, expected: unknown) {
  if (!signature) return { args: 'Set the function first.' };
  const argProblem = argsProblem(signature, args);
  if (argProblem) return { args: argProblem };
  const expectedProblem = valueProblem(signature.returns, expected, 'expected');
  if (expectedProblem) return { expected: expectedProblem };
  return null;
}

function invalid(fields: Record<string, string>) {
  return new AppError('VALIDATION_FAILED', 'Check the highlighted fields.', { fields });
}

async function referenceAccepted(db: Db, q: Question) {
  const n = await db.$count(
    submissions,
    and(
      eq(submissions.questionId, q.id),
      eq(submissions.purpose, 'REFERENCE'),
      eq(submissions.mode, 'SUBMIT'),
      eq(submissions.verdict, 'ACCEPTED'),
      eq(submissions.revision, q.revision),
    ),
  );
  return n > 0;
}

/** What still stops a question from being proposed or published. */
/**
 * What still stops a question from being proposed, published or used in an event. A
 * contest or company question follows the event checks in docs/prd.md, section 6.5.
 */
export async function missingParts(db: Db, q: Question): Promise<string[]> {
  const missing: string[] = [];
  const own = q.workspaceId !== null;
  if (own ? q.statement.trim().length === 0 : q.statement.trim().length < 20)
    missing.push(own ? 'A statement' : 'A statement of at least 20 characters');
  if (!own && !q.difficulty) missing.push('A difficulty');
  if (!own && q.topics.length === 0) missing.push('At least one topic');
  if (q.type === 'CODING') {
    if (!q.signature) missing.push('The function');
    const rows = await db
      .select({ isSample: tests.isSample })
      .from(tests)
      .where(eq(tests.questionId, q.id));
    if (!rows.some((t) => t.isSample)) missing.push('At least one example');
    const hidden = own ? 1 : 2;
    if (rows.filter((t) => !t.isSample).length < hidden)
      missing.push(own ? 'At least one hidden test' : 'At least two hidden tests');
    if (!(await referenceAccepted(db, q)))
      missing.push('A reference solution accepted on the current tests');
  } else {
    const options = await db.select().from(mcqOptions).where(eq(mcqOptions.questionId, q.id));
    if (options.length < 2) missing.push('At least two options');
    if (options.length > 6) missing.push('At most six options');
    if (!options.some((o) => o.isCorrect)) missing.push('A correct option');
    if (!own && !q.solution?.trim()) missing.push('An explanation');
  }
  return missing;
}

function summary(q: Question, author: string | null): z.infer<typeof authoredSummarySchema> {
  return {
    id: q.id,
    type: q.type,
    status: q.status,
    slug: q.slug,
    title: q.title,
    difficulty: q.difficulty,
    author,
    createdAt: q.createdAt.toISOString(),
  };
}

async function authorName(db: Db, id: string) {
  const [row] = await db.select({ username: users.username }).from(users).where(eq(users.id, id));
  return row?.username ?? null;
}

export async function authoredQuestion(
  db: Db,
  user: SessionUser,
  q: Question,
): Promise<z.infer<typeof authoredQuestionSchema>> {
  const role = await workspaceRole(db, user, q);
  const locked = q.workspaceId !== null && (await lockedByEvent(db, q.id));
  const [testRows, options, reviews, author, reference, missing] = await Promise.all([
    db.select().from(tests).where(eq(tests.questionId, q.id)).orderBy(asc(tests.position)),
    db
      .select()
      .from(mcqOptions)
      .where(eq(mcqOptions.questionId, q.id))
      .orderBy(asc(mcqOptions.position)),
    db
      .select({
        id: questionReviews.id,
        reviewer: users.username,
        decision: questionReviews.decision,
        comment: questionReviews.comment,
        createdAt: questionReviews.createdAt,
      })
      .from(questionReviews)
      .leftJoin(users, eq(users.id, questionReviews.reviewerId))
      .where(eq(questionReviews.questionId, q.id))
      .orderBy(asc(questionReviews.createdAt)),
    authorName(db, q.authorId),
    q.type === 'CODING' ? referenceAccepted(db, q) : Promise.resolve(false),
    missingParts(db, q),
  ]);
  const canProposeCopy =
    (role === 'OWNER' || role === 'RECRUITER') && (await eventsAllEnded(db, q.id));
  return {
    ...summary(q, author),
    statement: q.statement,
    topics: q.topics,
    signature: signatureOf(q),
    compare: q.compare,
    timeLimitMs: q.timeLimitMs,
    memoryLimitMb: q.memoryLimitMb,
    hints: q.hints,
    solution: q.solution,
    revision: q.revision,
    tests: testRows.map((t) => ({
      id: t.id,
      position: t.position,
      isSample: t.isSample,
      args: t.args,
      expected: t.expected,
      explanation: t.explanation,
    })),
    options: options.map((o) => ({ position: o.position, body: o.body, isCorrect: o.isCorrect })),
    reviews: reviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    referenceAccepted: reference,
    canEdit: canEdit(user, q, role, locked),
    workspaceId: q.workspaceId,
    canProposeCopy,
    missing,
  };
}

/** Used in at least one published event, and every such event has ended (REQ-3). */
async function eventsAllEnded(db: Db, questionId: string) {
  const used = await db
    .select({ endsAt: events.endsAt })
    .from(eventQuestions)
    .innerJoin(events, eq(events.id, eventQuestions.eventId))
    .where(and(eq(eventQuestions.questionId, questionId), eq(events.status, 'PUBLISHED')));
  const now = Date.now();
  return used.length > 0 && used.every((e) => e.endsAt.getTime() <= now);
}

/** Your questions; admins see every platform question; members see their account's. */
export async function listAuthored(
  db: Database,
  user: SessionUser,
  status?: Question['status'],
  workspaceId?: string,
) {
  if (workspaceId && !(await roleIn(db, user.id, workspaceId))) {
    throw new AppError('NOT_FOUND', 'No such account.');
  }
  const rows = await db
    .select({ q: questions, author: users.username })
    .from(questions)
    .leftJoin(users, eq(users.id, questions.authorId))
    .where(
      and(
        workspaceId
          ? eq(questions.workspaceId, workspaceId)
          : user.role === 'ADMIN'
            ? sql`${questions.workspaceId} IS NULL`
            : and(eq(questions.authorId, user.id), sql`${questions.workspaceId} IS NULL`),
        status ? eq(questions.status, status) : undefined,
      ),
    )
    .orderBy(desc(questions.createdAt))
    .limit(500);
  return { questions: rows.map((r) => summary(r.q, r.author)) };
}

export async function createQuestion(
  db: Database,
  user: SessionUser,
  body: z.infer<typeof createQuestionBodySchema>,
) {
  if (body.workspaceId) {
    const found = await roleIn(db, user.id, body.workspaceId);
    if (!found) throw new AppError('NOT_FOUND', 'No such account.');
    if (found.role === 'VIEWER') throw new AppError('NOT_ALLOWED', 'Viewers can’t add questions.');
    if (found.row.type === 'CONTEST' && body.type !== 'CODING')
      throw invalid({ type: 'Contests use coding questions only.' });
  }
  const [q] = await db
    .insert(questions)
    .values({
      authorId: user.id,
      workspaceId: body.workspaceId ?? null,
      type: body.type,
      status: body.workspaceId ? 'PRIVATE' : 'DRAFT',
      title: body.title,
      ...(body.type === 'CODING' && {
        signature: { name: 'solve', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
      }),
    })
    .returning();
  return authoredQuestion(db, user, q!);
}

export async function getAuthored(db: Database, user: SessionUser, id: string) {
  return authoredQuestion(db, user, await viewable(db, user, id));
}

export async function updateQuestion(
  db: Database,
  user: SessionUser,
  id: string,
  body: z.infer<typeof updateQuestionBodySchema>,
) {
  return db.transaction(async (tx) => {
    const q = await editable(tx, user, id);
    if (
      q.type === 'MCQ' &&
      (body.signature || body.compare || body.timeLimitMs || body.memoryLimitMb)
    )
      throw invalid({ signature: 'Multiple-choice questions have no function or limits.' });
    if (body.signature) {
      const rows = await tx.select().from(tests).where(eq(tests.questionId, id));
      const broken = rows.find((t) => testProblem(body.signature!, t.args, t.expected));
      if (broken)
        throw invalid({
          signature: `Test ${broken.position} doesn’t fit this function. Change or remove it first.`,
        });
    }
    const signatureChanged =
      body.signature !== undefined &&
      JSON.stringify(body.signature) !== JSON.stringify(q.signature);
    const judged =
      signatureChanged ||
      (body.compare !== undefined && body.compare !== q.compare) ||
      (body.timeLimitMs !== undefined && body.timeLimitMs !== q.timeLimitMs) ||
      (body.memoryLimitMb !== undefined && body.memoryLimitMb !== q.memoryLimitMb);
    const [updated] = await tx
      .update(questions)
      .set({ ...body, ...(judged && { revision: sql`${questions.revision} + 1` }) })
      .where(eq(questions.id, id))
      .returning();
    return authoredQuestion(tx, user, updated!);
  });
}

export async function deleteQuestion(db: Database, user: SessionUser, id: string) {
  await db.transaction(async (tx) => {
    const q = await load(tx, id, true);
    const role = q ? await workspaceRole(tx, user, q) : null;
    if (!q || !canView(user, q, role)) throw notFound();
    const deletable = q.workspaceId
      ? canEdit(user, q, role)
      : q.authorId === user.id || user.role === 'ADMIN'
        ? ['DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(q.status)
        : false;
    if (!deletable) throw new AppError('NOT_ALLOWED', 'Only unpublished questions can be deleted.');
    if (q.workspaceId && (await tx.$count(eventQuestions, eq(eventQuestions.questionId, id))) > 0)
      throw new AppError('NOT_ALLOWED', 'Remove it from your events first.');
    const used = await tx.$count(
      submissions,
      and(eq(submissions.questionId, id), ne(submissions.purpose, 'REFERENCE')),
    );
    if (used > 0)
      throw new AppError('NOT_ALLOWED', 'People have answered this question, so it stays.');
    await tx.delete(submissions).where(eq(submissions.questionId, id));
    await tx.delete(questions).where(eq(questions.id, id));
  });
}

export async function setOptions(
  db: Database,
  user: SessionUser,
  id: string,
  body: z.infer<typeof optionsBodySchema>,
) {
  return db.transaction(async (tx) => {
    const q = await editable(tx, user, id);
    if (q.type !== 'MCQ')
      throw invalid({ options: 'Only multiple-choice questions have options.' });
    await tx.delete(mcqOptions).where(eq(mcqOptions.questionId, id));
    await tx
      .insert(mcqOptions)
      .values(body.options.map((o, i) => ({ questionId: id, position: i + 1, ...o })));
    if (q.status === 'PUBLISHED') await bumpRevision(tx, id);
    return authoredQuestion(tx, user, (await load(tx, id))!);
  });
}

async function codingForTests(tx: Transaction, user: SessionUser, id: string) {
  const q = await editable(tx, user, id);
  if (q.type !== 'CODING') throw invalid({ args: 'Only coding questions have tests.' });
  return q;
}

export async function addTest(
  db: Database,
  user: SessionUser,
  id: string,
  body: z.infer<typeof testBodySchema>,
) {
  return db.transaction(async (tx) => {
    const q = await codingForTests(tx, user, id);
    const problem = testProblem(signatureOf(q), body.args, body.expected);
    if (problem) throw invalid(problem);
    const [{ last } = { last: 0 }] = await tx
      .select({ last: max(tests.position) })
      .from(tests)
      .where(eq(tests.questionId, id));
    if ((last ?? 0) >= MAX_TESTS)
      throw invalid({ args: `A question has at most ${MAX_TESTS} tests.` });
    await tx.insert(tests).values({ questionId: id, position: (last ?? 0) + 1, ...body });
    await bumpRevision(tx, id);
    return authoredQuestion(tx, user, (await load(tx, id))!);
  });
}

export async function updateTest(
  db: Database,
  user: SessionUser,
  id: string,
  testId: string,
  body: z.infer<typeof updateTestBodySchema>,
) {
  return db.transaction(async (tx) => {
    const q = await codingForTests(tx, user, id);
    const [test] = await tx
      .select()
      .from(tests)
      .where(and(eq(tests.id, testId), eq(tests.questionId, id)));
    if (!test) throw new AppError('NOT_FOUND', "This test doesn't exist.");
    const next = { ...test, ...body };
    const problem = testProblem(signatureOf(q), next.args, next.expected);
    if (problem) throw invalid(problem);
    await tx.update(tests).set(body).where(eq(tests.id, testId));
    await bumpRevision(tx, id);
    return authoredQuestion(tx, user, (await load(tx, id))!);
  });
}

export async function deleteTest(db: Database, user: SessionUser, id: string, testId: string) {
  return db.transaction(async (tx) => {
    await codingForTests(tx, user, id);
    const [gone] = await tx
      .delete(tests)
      .where(and(eq(tests.id, testId), eq(tests.questionId, id)))
      .returning();
    if (!gone) throw new AppError('NOT_FOUND', "This test doesn't exist.");
    // Close the gap; the unique key is checked at commit.
    await tx
      .update(tests)
      .set({ position: sql`${tests.position} - 1` })
      .where(and(eq(tests.questionId, id), sql`${tests.position} > ${gone.position}`));
    await bumpRevision(tx, id);
    return authoredQuestion(tx, user, (await load(tx, id))!);
  });
}

/**
 * A ZIP of `01.in.json` (the arguments, as a JSON list) and `01.out.json` (the
 * expected value) pairs, added as hidden tests in name order. `dryRun` checks only.
 */
export async function importTests(
  db: Database,
  user: SessionUser,
  id: string,
  zip: Buffer,
  dryRun: boolean,
) {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(zip), {
      filter: (f) => !f.name.endsWith('/') && f.originalSize <= 2 * 1024 * 1024,
    });
  } catch {
    throw invalid({ file: 'This isn’t a ZIP file we can read.' });
  }
  const names = Object.keys(files).map((n) => n.split('/').pop()!);
  const byName = new Map(Object.entries(files).map(([n, b]) => [n.split('/').pop()!, b]));
  const stems = [
    ...new Set(names.filter((n) => /^\w+\.in\.json$/.test(n)).map((n) => n.slice(0, -8))),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (stems.length === 0)
    throw invalid({ file: 'Add pairs named like 01.in.json and 01.out.json.' });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parse = (name: string) => {
    const bytes = byName.get(name);
    if (!bytes) throw invalid({ file: `${name} is missing.` });
    try {
      return JSON.parse(decoder.decode(bytes)) as unknown;
    } catch {
      throw invalid({ file: `${name} isn’t valid JSON.` });
    }
  };
  const pairs = stems.map((stem) => ({
    stem,
    args: parse(`${stem}.in.json`),
    expected: parse(`${stem}.out.json`),
  }));

  return db.transaction(async (tx) => {
    const q = await codingForTests(tx, user, id);
    const signature = signatureOf(q);
    for (const p of pairs) {
      const problem = testProblem(signature, p.args, p.expected);
      if (problem) throw invalid({ file: `${p.stem}: ${Object.values(problem)[0]}` });
    }
    const [{ last } = { last: 0 }] = await tx
      .select({ last: max(tests.position) })
      .from(tests)
      .where(eq(tests.questionId, id));
    const start = last ?? 0;
    if (start + pairs.length > MAX_TESTS)
      throw invalid({
        file: `A question has at most ${MAX_TESTS} tests; this would make ${start + pairs.length}.`,
      });
    if (!dryRun) {
      await tx.insert(tests).values(
        pairs.map((p, i) => ({
          questionId: id,
          position: start + i + 1,
          isSample: false,
          args: p.args as unknown[],
          expected: p.expected,
        })),
      );
      await bumpRevision(tx, id);
    }
    return { added: pairs.length, dryRun };
  });
}

export async function propose(db: Database, user: SessionUser, id: string) {
  return db.transaction(async (tx) => {
    const q = await load(tx, id, true);
    if (q?.workspaceId) return proposeCopy(tx, user, q);
    if (q?.authorId !== user.id) throw notFound();
    if (!AUTHOR_EDITABLE.has(q.status))
      throw new AppError(
        'NOT_ALLOWED',
        'Only drafts and questions sent back for changes can be proposed.',
      );
    const missing = await missingParts(tx, q);
    if (missing.length > 0)
      throw new AppError('NOT_ALLOWED', `It isn’t ready yet. Still needed: ${missing.join('; ')}.`);
    const [updated] = await tx
      .update(questions)
      .set({ status: 'SUBMITTED' })
      .where(eq(questions.id, id))
      .returning();
    return authoredQuestion(tx, user, updated!);
  });
}

/**
 * REQ-3: an account's own question goes for review as a copy, once every
 * published event that used it has ended (AC-REQ-3.1). The copy belongs to the
 * person who proposed it; the account's question is left as it is. Platform
 * questions need more than account ones (a longer statement, a difficulty,
 * topics, two hidden tests), so an incomplete copy stays a draft in the
 * person's own proposals until they finish it.
 */
async function proposeCopy(tx: Transaction, user: SessionUser, q: Question) {
  const role = await workspaceRole(tx, user, q);
  if (role === null) throw notFound();
  if (role === 'VIEWER')
    throw new AppError('NOT_ALLOWED', 'Only owners and recruiters can propose this question.');
  if (!(await eventsAllEnded(tx, q.id)))
    throw new AppError(
      'NOT_ALLOWED',
      'A question can be proposed once the contest or hiring test that used it has ended.',
    );

  const [account] = await tx
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, q.workspaceId!));
  const [copy] = await tx
    .insert(questions)
    .values({
      authorId: user.id,
      type: q.type,
      status: 'DRAFT',
      title: q.title,
      statement: q.statement,
      difficulty: q.difficulty,
      topics: q.topics,
      signature: q.signature,
      compare: q.compare,
      timeLimitMs: q.timeLimitMs,
      memoryLimitMb: q.memoryLimitMb,
      hints: q.hints,
      solution: q.solution,
      source: account!.name,
    })
    .returning();
  const ownTests = await tx.select().from(tests).where(eq(tests.questionId, q.id));
  if (ownTests.length > 0)
    await tx.insert(tests).values(
      ownTests.map((t) => ({
        questionId: copy!.id,
        position: t.position,
        isSample: t.isSample,
        args: t.args,
        expected: t.expected,
        explanation: t.explanation,
      })),
    );
  const options = await tx.select().from(mcqOptions).where(eq(mcqOptions.questionId, q.id));
  if (options.length > 0)
    await tx.insert(mcqOptions).values(options.map((o) => ({ ...o, questionId: copy!.id })));
  // The same tests, so the reference the account's question passed still holds.
  const [reference] = await tx
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.questionId, q.id),
        eq(submissions.purpose, 'REFERENCE'),
        eq(submissions.mode, 'SUBMIT'),
        eq(submissions.verdict, 'ACCEPTED'),
        eq(submissions.revision, q.revision),
      ),
    )
    .orderBy(desc(submissions.receivedAt))
    .limit(1);
  if (reference)
    await tx.insert(submissions).values({
      userId: user.id,
      questionId: copy!.id,
      purpose: 'REFERENCE',
      mode: 'SUBMIT',
      language: reference.language,
      code: reference.code,
      idempotencyKey: randomUUID(),
      status: 'DONE',
      verdict: 'ACCEPTED',
      testsTotal: reference.testsTotal,
      testsPassed: reference.testsPassed,
      revision: copy!.revision,
      receivedAt: new Date(),
    });
  const complete = (await missingParts(tx, copy!)).length === 0;
  const [result] = complete
    ? await tx
        .update(questions)
        .set({ status: 'SUBMITTED' })
        .where(eq(questions.id, copy!.id))
        .returning()
    : [copy!];
  await recordAudit(tx, {
    actorId: user.id,
    action: 'question.propose-copy',
    targetType: 'question',
    targetId: copy!.id,
    reason: null,
    details: { from: q.id, workspaceId: q.workspaceId, title: q.title, complete },
  });
  return authoredQuestion(tx, user, result!);
}

/** "Two Sum Closest" → "two-sum-closest", then -2, -3… if taken. */
async function freeSlug(tx: Transaction, title: string) {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'question';
  const taken = new Set(
    (
      await tx
        .select({ slug: questions.slug })
        .from(questions)
        .where(sql`${questions.slug} = ${base} OR ${questions.slug} LIKE ${`${base}-%`}`)
    ).map((r) => r.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * A question in a published contest that hasn't ended stays hidden from the
 * global list, so nobody can read it there mid-contest (AC-RANK-4.1).
 */
async function heldByEvent(tx: Transaction, questionId: string) {
  const [row] = await tx
    .select({ title: events.title })
    .from(eventQuestions)
    .innerJoin(events, eq(events.id, eventQuestions.eventId))
    .where(
      and(
        eq(eventQuestions.questionId, questionId),
        eq(events.status, 'PUBLISHED'),
        sql`${events.endsAt} > now()`,
      ),
    )
    .limit(1);
  return row?.title ?? null;
}

async function publish(tx: Transaction, q: Question) {
  const held = await heldByEvent(tx, q.id);
  if (held) throw new AppError('NOT_ALLOWED', `It’s in “${held}”, which hasn’t ended yet.`);
  return (
    await tx
      .update(questions)
      .set({ status: 'PUBLISHED', slug: q.slug ?? (await freeSlug(tx, q.title)) })
      .where(eq(questions.id, q.id))
      .returning()
  )[0]!;
}

/**
 * RANK-4: after a weekly contest, an admin publishes its questions to the global
 * list. Questions that already are, or that still miss platform parts, are
 * reported back rather than failing the rest.
 */
export async function publishWeeklyQuestions(db: Database, admin: SessionUser, eventId: string) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.kind, 'WEEKLY')))
      .for('update');
    if (event?.status !== 'PUBLISHED')
      throw new AppError('NOT_FOUND', "This contest doesn't exist.");
    if (event.endsAt.getTime() > Date.now())
      throw new AppError('NOT_ALLOWED', 'Questions can be published once the contest has ended.');
    const rows = await tx
      .select({ q: questions })
      .from(eventQuestions)
      .innerJoin(questions, eq(questions.id, eventQuestions.questionId))
      .where(eq(eventQuestions.eventId, event.id))
      .orderBy(asc(eventQuestions.position));
    const published: string[] = [];
    const skipped: { title: string; reason: string }[] = [];
    for (const { q } of rows) {
      if (q.status === 'PUBLISHED') {
        skipped.push({ title: q.title, reason: 'Already published' });
        continue;
      }
      const missing = await missingParts(tx, q);
      if (missing.length > 0) {
        skipped.push({ title: q.title, reason: `Still needed: ${missing.join('; ')}` });
        continue;
      }
      await publish(tx, q);
      published.push(q.title);
    }
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'weekly.publish-questions',
      targetType: 'event',
      targetId: event.id,
      reason: null,
      details: { published, skipped },
    });
    return { published, skipped };
  });
}

export async function reviewQueue(db: Database, user: SessionUser) {
  const rows = await db
    .select({ q: questions, author: users.username })
    .from(questions)
    .leftJoin(users, eq(users.id, questions.authorId))
    .where(and(eq(questions.status, 'SUBMITTED'), ne(questions.authorId, user.id)))
    .orderBy(asc(questions.createdAt));
  return { questions: rows.map((r) => summary(r.q, r.author)) };
}

/** Approve, reject or send back (REQ-2). Nobody reviews their own question. */
export async function decide(
  db: Database,
  user: SessionUser,
  id: string,
  body: z.infer<typeof decisionBodySchema>,
) {
  return db.transaction(async (tx) => {
    const q = await load(tx, id, true);
    if (q?.status !== 'SUBMITTED') throw notFound();
    if (q.authorId === user.id)
      throw new AppError('NOT_ALLOWED', 'Someone else has to review your own question.');
    if (body.decision === 'APPROVED') {
      const missing = await missingParts(tx, q);
      if (missing.length > 0)
        throw new AppError(
          'NOT_ALLOWED',
          `It can’t be published yet. Still needed: ${missing.join('; ')}.`,
        );
    }
    await tx.insert(questionReviews).values({ questionId: id, reviewerId: user.id, ...body });
    const updated =
      body.decision === 'APPROVED'
        ? await publish(tx, q)
        : (
            await tx
              .update(questions)
              .set({ status: body.decision })
              .where(eq(questions.id, id))
              .returning()
          )[0]!;
    await recordAudit(tx, {
      actorId: user.id,
      action: `question.${body.decision.toLowerCase().replace('_', '-')}`,
      targetType: 'question',
      targetId: id,
      reason: body.comment,
      details: { title: q.title },
    });
    return authoredQuestion(tx, user, updated);
  });
}

export async function adminPublish(db: Database, user: SessionUser, id: string, reason: string) {
  return db.transaction(async (tx) => {
    const q = await load(tx, id, true);
    if (q?.workspaceId !== null) throw notFound();
    if (!['DRAFT', 'CHANGES_REQUESTED', 'SUBMITTED', 'ARCHIVED', 'PRIVATE'].includes(q.status))
      throw new AppError('NOT_ALLOWED', 'This question can’t be published from here.');
    const missing = await missingParts(tx, q);
    if (missing.length > 0)
      throw new AppError(
        'NOT_ALLOWED',
        `It can’t be published yet. Still needed: ${missing.join('; ')}.`,
      );
    const updated = await publish(tx, q);
    await recordAudit(tx, {
      actorId: user.id,
      action: 'question.publish',
      targetType: 'question',
      targetId: id,
      reason,
      details: { title: q.title },
    });
    return authoredQuestion(tx, user, updated);
  });
}

/** Leaves every list; solves and submissions stay (AC-ADMIN-1.1). */
export async function adminArchive(db: Database, user: SessionUser, id: string, reason: string) {
  return db.transaction(async (tx) => {
    const q = await load(tx, id, true);
    if (q?.workspaceId !== null) throw notFound();
    if (q.status !== 'PUBLISHED')
      throw new AppError('NOT_ALLOWED', 'Only published questions can be archived.');
    const [updated] = await tx
      .update(questions)
      .set({ status: 'ARCHIVED' })
      .where(eq(questions.id, id))
      .returning();
    await recordAudit(tx, {
      actorId: user.id,
      action: 'question.archive',
      targetType: 'question',
      targetId: id,
      reason,
      details: { title: q.title },
    });
    return authoredQuestion(tx, user, updated!);
  });
}
