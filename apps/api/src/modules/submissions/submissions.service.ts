import { and, asc, count, desc, eq, inArray, lt, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  createSubmissionBodySchema,
  submissionListSchema,
  submissionQuerySchema,
  submissionSchema,
  submissionSummarySchema,
} from '../../contracts/submissions.js';
import type { Database } from '../../db/client.js';
import {
  attemptQuestions,
  attempts,
  judgeJobs,
  questions,
  submissions,
  submissionTests,
  tests,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { databaseError, type SessionUser } from '../auth/index.js';
import { roleIn } from '../workspaces/workspaces.service.js';
import { openContestEntry } from '../contests/entry.js';
import { beingTested, openAttempt } from '../mock/mock.service.js';

type CreateBody = z.output<typeof createSubmissionBodySchema>;
type Summary = z.infer<typeof submissionSummarySchema>;
type Full = z.infer<typeof submissionSchema>;
type Row = typeof submissions.$inferSelect;

/** Queue order (docs/architecture.md, section 4): lower runs first. */
export const priorities = { CONTEST: 0, HIRING: 0, MOCK: 1, PRACTICE: 2, REFERENCE: 3 } as const;

const PAGE = 25;

/** A hiring Submit tells the candidate nothing about correctness (HIRE-6). */
const hidden = (row: Row) => row.purpose === 'HIRING' && row.mode === 'SUBMIT';

export function toSummary(row: Row): Summary {
  if (hidden(row)) {
    return {
      ...toSummary({ ...row, purpose: 'MOCK' }),
      verdict: null,
      testsPassed: 0,
      testsTotal: 0,
      timeMs: null,
      memoryKb: null,
    };
  }
  return {
    id: row.id,
    questionId: row.questionId,
    attemptId: row.attemptId,
    mode: row.mode,
    language: row.language,
    status: row.status,
    verdict: row.verdict,
    testsPassed: row.testsPassed,
    testsTotal: row.testsTotal,
    timeMs: row.timeMs,
    memoryKb: row.memoryKb,
    receivedAt: row.receivedAt.toISOString(),
    judgedAt: row.judgedAt?.toISOString() ?? null,
  };
}

const notFound = () => new AppError('NOT_FOUND', "This submission doesn't exist.");

/** Can this person send reference solutions? Workspace questions: their owner and recruiters. */
async function canEdit(
  db: Database,
  user: SessionUser,
  question: { authorId: string; workspaceId: string | null },
): Promise<boolean> {
  if (question.workspaceId) {
    const role = (await roleIn(db, user.id, question.workspaceId))?.role;
    return role === 'OWNER' || role === 'RECRUITER';
  }
  return user.role === 'ADMIN' || question.authorId === user.id;
}

/** Same key and same body is a retry; the same key with a different body is a mistake. */
function sameRequest(row: Row, body: CreateBody): boolean {
  return (
    row.questionId === body.questionId &&
    row.attemptId === body.attemptId &&
    row.mode === body.mode &&
    row.language === body.language &&
    row.code === body.code &&
    (row.purpose === 'REFERENCE') === body.reference
  );
}

async function byKey(db: Database, userId: string, key: string): Promise<Row | undefined> {
  const [row] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.userId, userId), eq(submissions.idempotencyKey, key)));
  return row;
}

function replay(row: Row, body: CreateBody): { created: false; submission: Summary } {
  if (!sameRequest(row, body))
    throw new AppError(
      'IDEMPOTENCY_CONFLICT',
      'This Idempotency-Key was already used for a different submission.',
    );
  return { created: false, submission: toSummary(row) };
}

/**
 * Saves a Run or Submit and queues it, in one transaction (JUDGE-8). Practice needs a
 * published coding question; a mock test needs the question to be in the running test.
 */
export async function createSubmission(
  db: Database,
  user: SessionUser,
  idempotencyKey: string,
  body: CreateBody,
): Promise<{ created: boolean; submission: Summary }> {
  const existing = await byKey(db, user.id, idempotencyKey);
  if (existing) return replay(existing, body);

  const [question] = await db.select().from(questions).where(eq(questions.id, body.questionId));
  if (question?.type !== 'CODING') throw new AppError('NOT_FOUND', "This question doesn't exist.");

  let purpose: 'PRACTICE' | 'REFERENCE' | 'MOCK' | 'CONTEST' | 'HIRING';
  if (body.attemptId !== null) {
    const [own] = await db
      .select({ kind: attempts.kind })
      .from(attempts)
      .where(and(eq(attempts.id, body.attemptId), eq(attempts.userId, user.id)));
    if (own?.kind === 'CONTEST') {
      // Contest entries: its own questions, from the start up to the end (CON-9).
      await openContestEntry(db, body.attemptId, question.id);
      purpose = 'CONTEST';
    } else {
      // Inside a test: only its own questions, and only before it ends (AC-MOCK-3.2).
      const attempt = await openAttempt(db, user.id, body.attemptId);
      if (attempt.kind === 'CONTEST')
        throw new AppError('NOT_FOUND', "This attempt doesn't exist.");
      const inTest = await db.$count(
        attemptQuestions,
        and(
          eq(attemptQuestions.attemptId, attempt.id),
          eq(attemptQuestions.questionId, question.id),
        ),
      );
      if (inTest === 0) throw new AppError('NOT_FOUND', 'This question is not in the test.');
      purpose = attempt.kind === 'HIRING' ? 'HIRING' : 'MOCK';
    }
  } else if (body.reference) {
    if (!(await canEdit(db, user, question)))
      throw new AppError(
        'NOT_ALLOWED',
        'Only editors of this question can send a reference solution.',
      );
    purpose = 'REFERENCE';
  } else {
    if (question.status !== 'PUBLISHED')
      throw new AppError('NOT_FOUND', "This question doesn't exist.");
    // Practising a question you are being tested on would leak it (PRAC-4).
    if (await beingTested(db, user.id, question.id))
      throw new AppError(
        'BEING_TESTED',
        'You are in a test with this question. Use the test screen.',
      );
    purpose = 'PRACTICE';
  }

  const testFilter =
    body.mode === 'RUN'
      ? and(eq(tests.questionId, question.id), eq(tests.isSample, true))
      : eq(tests.questionId, question.id);
  const [counted] = await db.select({ n: count() }).from(tests).where(testFilter);
  const testsTotal = counted?.n ?? 0;
  if (testsTotal === 0)
    throw new AppError(
      'VALIDATION_FAILED',
      body.mode === 'RUN'
        ? 'This question has no samples to run yet.'
        : 'This question has no tests yet.',
    );

  try {
    const row = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(submissions)
        .values({
          userId: user.id,
          questionId: question.id,
          attemptId: body.attemptId,
          purpose,
          mode: body.mode,
          language: body.language,
          code: body.code,
          idempotencyKey,
          testsTotal,
          revision: question.revision,
        })
        .returning();
      if (!inserted) throw new Error('Insert returned no submission');
      await tx
        .insert(judgeJobs)
        .values({ submissionId: inserted.id, priority: priorities[purpose] });
      return inserted;
    });
    return { created: true, submission: toSummary(row) };
  } catch (error) {
    // Two copies of the same request at once: the other one won.
    if (databaseError(error)?.constraint === 'submissions_idempotency_key') {
      const winner = await byKey(db, user.id, idempotencyKey);
      if (winner) return replay(winner, body);
    }
    throw error;
  }
}

/** Own submissions, newest first (JUDGE-7). */
export async function listSubmissions(
  db: Database,
  userId: string,
  query: z.output<typeof submissionQuerySchema>,
): Promise<z.infer<typeof submissionListSchema>> {
  const filters: SQL[] = [eq(submissions.userId, userId)];
  if (query.questionId) filters.push(eq(submissions.questionId, query.questionId));
  if (query.attemptId) filters.push(eq(submissions.attemptId, query.attemptId));
  if (query.mode) filters.push(eq(submissions.mode, query.mode));
  if (query.before) filters.push(lt(submissions.id, query.before));
  const rows = await db
    .select()
    .from(submissions)
    .where(and(...filters))
    .orderBy(desc(submissions.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const ids = [...new Set(page.map((r) => r.questionId))];
  const named =
    ids.length === 0
      ? []
      : await db
          .select({
            id: questions.id,
            title: questions.title,
            // Only a published question has a public page.
            slug: sql<
              string | null
            >`CASE WHEN ${questions.status} = 'PUBLISHED' THEN ${questions.slug} END`,
          })
          .from(questions)
          .where(inArray(questions.id, ids));
  return {
    submissions: page.map(toSummary),
    nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
    questions: named,
  };
}

/** One of the person's own submissions, with code and results. Hidden tests show four fields. */
export async function findSubmission(db: Database, userId: string, id: string): Promise<Full> {
  const [row] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.id, id), eq(submissions.userId, userId)));
  if (!row) throw notFound();
  const results = await db
    .select()
    .from(submissionTests)
    .where(eq(submissionTests.submissionId, id))
    .orderBy(asc(submissionTests.position));
  return {
    ...toSummary(row),
    code: row.code,
    compileOutput: hidden(row) ? null : row.compileOutput,
    tests: (hidden(row) ? [] : results).map((t) =>
      t.isSample
        ? {
            position: t.position,
            isSample: true,
            verdict: t.verdict,
            timeMs: t.timeMs,
            args: t.args ?? [],
            expected: t.expected,
            returned: t.returned,
            printed: t.printed,
            errorText: t.errorText,
          }
        : { position: t.position, isSample: false, verdict: t.verdict, timeMs: t.timeMs },
    ),
  };
}
