import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  claimedJobSchema,
  heartbeatBodySchema,
  judgeTestsSchema,
  releaseBodySchema,
  resultBodySchema,
} from '../../contracts/judge.js';
import type { Database, Transaction } from '../../db/client.js';
import {
  judgeJobs,
  judges,
  questions,
  submissions,
  submissionTests,
  tests,
} from '../../db/schema/index.js';
import {
  buildProgram,
  encodeArgs,
  newMarker,
  signatureSchema,
  sourceFile,
} from '../../harness/index.js';
import { AppError } from '../../http/errors.js';

type ClaimedJob = z.infer<typeof claimedJobSchema>;

const LEASE_SECONDS = 30;
/** After a release: 2 s before the second try, 10 s before the third (docs/architecture.md, section 4). */
const RETRY_DELAY_SECONDS = [2, 10] as const;
export const MAX_ATTEMPTS = 3;

export const hashJudgeToken = (token: string) => createHash('sha256').update(token).digest();

/** Finds the enabled judge with this token and notes that it was seen. */
export async function authenticateJudge(db: Database, token: string): Promise<string | null> {
  const [judge] = await db
    .update(judges)
    .set({ lastSeenAt: sql`now()` })
    .where(and(eq(judges.tokenHash, hashJudgeToken(token)), eq(judges.enabled, true)))
    .returning({ id: judges.id });
  return judge?.id ?? null;
}

/** Adds a judge, or gives an existing one a new token. Returns the token, shown once. */
export async function addJudge(db: Database, id: string, slots: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db
    .insert(judges)
    .values({ id, tokenHash: hashJudgeToken(token), slots })
    .onConflictDoUpdate({
      target: judges.id,
      set: { tokenHash: hashJudgeToken(token), slots, enabled: true },
    });
  return token;
}

/**
 * Leases the next job for 30 s. `SKIP LOCKED` lets several judges claim at once
 * (docs/architecture.md, section 4). The program is built here, with a new marker.
 */
export async function claimJob(
  db: Database,
  judgeId: string,
  options: { purposes?: readonly string[] } = {},
): Promise<ClaimedJob | null> {
  const onlyPurposes = options.purposes
    ? sql`AND submission_id IN (SELECT id FROM submissions WHERE purpose IN (${sql.join(
        options.purposes.map((p) => sql`${p}`),
        sql`, `,
      )}))`
    : sql``;
  return db.transaction(async (tx) => {
    const claimed = await tx.execute<{
      submission_id: string;
      lease_token: string;
      attempts: number;
    }>(sql`
      UPDATE judge_jobs SET
        judge_id = ${judgeId},
        attempts = attempts + 1,
        lease_token = gen_random_uuid(),
        lease_expires_at = now() + make_interval(secs => ${LEASE_SECONDS})
      WHERE submission_id = (
        SELECT submission_id FROM judge_jobs
        WHERE available_at <= now()
          AND attempts < ${MAX_ATTEMPTS}
          AND (lease_expires_at IS NULL OR lease_expires_at < now())
          ${onlyPurposes}
        ORDER BY priority, created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING submission_id, lease_token, attempts
    `);
    const job = claimed.rows[0];
    if (!job) return null;

    const [row] = await tx
      .select({ submission: submissions, question: questions })
      .from(submissions)
      .innerJoin(questions, eq(questions.id, submissions.questionId))
      .where(eq(submissions.id, job.submission_id));
    if (!row) throw new Error(`Job ${job.submission_id} has no submission`);
    const { submission, question } = row;
    const signature = signatureSchema.parse(question.signature);

    // Tests may have changed since the person sent it: judge against the current ones.
    const testFilter =
      submission.mode === 'RUN'
        ? and(eq(tests.questionId, question.id), eq(tests.isSample, true))
        : eq(tests.questionId, question.id);
    const [{ total } = { total: 0 }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(tests)
      .where(testFilter);
    await tx
      .update(submissions)
      .set({ status: 'RUNNING', testsPassed: 0, revision: question.revision, testsTotal: total })
      .where(eq(submissions.id, submission.id));

    const marker = newMarker();
    return {
      submissionId: submission.id,
      leaseToken: job.lease_token,
      attempt: Number(job.attempts),
      mode: submission.mode,
      language: submission.language,
      program: buildProgram(signature, submission.language, submission.code, marker),
      sourceFile: sourceFile[submission.language],
      marker,
      returns: signature.returns,
      compare: question.compare,
      timeLimitMs: question.timeLimitMs,
      memoryLimitMb: question.memoryLimitMb,
      questionId: question.id,
      revision: question.revision,
      samplesOnly: submission.mode === 'RUN',
      stopAtFirstFailure: submission.mode === 'SUBMIT',
    };
  });
}

/** A question's tests in the wrapper's input format: samples first, then hidden ones. */
export async function judgeTests(
  db: Database,
  questionId: string,
  revision: number,
): Promise<z.infer<typeof judgeTestsSchema>> {
  const [question] = await db
    .select({ revision: questions.revision, signature: questions.signature })
    .from(questions)
    .where(eq(questions.id, questionId));
  if (!question?.signature) throw new AppError('NOT_FOUND', "This question doesn't exist.");
  if (question.revision !== revision)
    throw new AppError(
      'LEASE_LOST',
      'The tests changed. Give the job back so it is claimed again.',
    );
  const signature = signatureSchema.parse(question.signature);
  const rows = await db
    .select()
    .from(tests)
    .where(eq(tests.questionId, questionId))
    .orderBy(desc(tests.isSample), asc(tests.position));
  return {
    revision,
    tests: rows.map((t) => ({
      position: t.position,
      isSample: t.isSample,
      stdin: encodeArgs(signature, t.args),
      expected: t.expected,
    })),
  };
}

const leaseLost = () =>
  new AppError('LEASE_LOST', 'This lease has ended. Another judge may have the job now.');

const ownsLease = (judgeId: string, submissionId: string, leaseToken: string) =>
  and(
    eq(judgeJobs.submissionId, submissionId),
    eq(judgeJobs.judgeId, judgeId),
    eq(judgeJobs.leaseToken, leaseToken),
  );

/** Extends the lease by 30 s and saves progress. */
export async function heartbeat(
  db: Database,
  judgeId: string,
  submissionId: string,
  body: z.output<typeof heartbeatBodySchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [job] = await tx
      .update(judgeJobs)
      .set({ leaseExpiresAt: sql`now() + make_interval(secs => ${LEASE_SECONDS})` })
      .where(ownsLease(judgeId, submissionId, body.leaseToken))
      .returning({ id: judgeJobs.submissionId });
    if (!job) throw leaseLost();
    await tx
      .update(submissions)
      .set({ testsPassed: sql`least(${body.testsPassed}, ${submissions.testsTotal})` })
      .where(eq(submissions.id, submissionId));
  });
}

/** Gives a job back after a sandbox failure; it's retried after a short wait. */
export async function releaseJob(
  db: Database,
  judgeId: string,
  submissionId: string,
  body: z.output<typeof releaseBodySchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [job] = await tx
      .update(judgeJobs)
      .set({
        judgeId: null,
        leaseToken: null,
        leaseExpiresAt: null,
        availableAt: sql`now() + CASE WHEN ${judgeJobs.attempts} <= 1 THEN ${sql.raw(`interval '${RETRY_DELAY_SECONDS[0]} seconds'`)} ELSE ${sql.raw(`interval '${RETRY_DELAY_SECONDS[1]} seconds'`)} END`,
      })
      .where(ownsLease(judgeId, submissionId, body.leaseToken))
      .returning({ id: judgeJobs.submissionId });
    if (!job) throw leaseLost();
    await tx
      .update(submissions)
      .set({ status: 'QUEUED', testsPassed: 0, judgeNote: body.reason })
      .where(eq(submissions.id, submissionId));
  });
}

/**
 * Saves a verdict in one transaction: checks the lease, stores the results, deletes the
 * job and records a solve. Anything sent for a hidden test is dropped (JUDGE-4).
 */
export async function saveResult(
  db: Database,
  judgeId: string,
  submissionId: string,
  body: z.output<typeof resultBodySchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [job] = await tx
      .delete(judgeJobs)
      .where(ownsLease(judgeId, submissionId, body.leaseToken))
      .returning({ id: judgeJobs.submissionId });
    if (!job) throw leaseLost();

    const [submission] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId));
    if (!submission) throw leaseLost();
    const known = new Map(
      (await tx.select().from(tests).where(eq(tests.questionId, submission.questionId))).map(
        (t) => [t.position, t],
      ),
    );
    const seen = new Set<number>();
    const rows = body.tests.map((result) => {
      const test = known.get(result.position);
      if (!test || seen.has(result.position))
        throw new AppError(
          'VALIDATION_FAILED',
          `Test ${result.position} isn't part of this question.`,
        );
      seen.add(result.position);
      const base = {
        submissionId,
        position: result.position,
        isSample: test.isSample,
        verdict: result.verdict,
        timeMs: result.timeMs,
        memoryKb: result.memoryKb,
      };
      return test.isSample
        ? {
            ...base,
            args: test.args,
            expected: test.expected,
            returned: result.returned ?? null,
            printed: result.printed ?? null,
            errorText: result.errorText ?? null,
          }
        : base;
    });
    if (rows.length > 0) await tx.insert(submissionTests).values(rows);

    const testsPassed = body.tests.filter((t) => t.verdict === 'ACCEPTED').length;
    await tx
      .update(submissions)
      .set({
        status: 'DONE',
        verdict: body.verdict,
        testsPassed,
        timeMs: body.timeMs,
        memoryKb: body.memoryKb,
        compileOutput: body.compileOutput,
        judgedAt: sql`now()`,
      })
      .where(eq(submissions.id, submissionId));

    if (
      (submission.purpose === 'PRACTICE' || submission.purpose === 'MOCK') &&
      submission.mode === 'SUBMIT'
    )
      await recordSolve(tx, submission.userId, submission.questionId, body.verdict === 'ACCEPTED');
  });
}

/**
 * A solve is the earliest accepted practice or mock-test submit of a question (STREAK-1,
 * PRD 6.7). It uses the
 * submission's own time, so a rejudge keeps original times (ADMIN-3); the day is in the
 * person's time zone. Two accepts finishing at once still make one solve (AC-PROF-1.2).
 */
async function recordSolve(tx: Transaction, userId: string, questionId: string, accepted: boolean) {
  const earliest = sql`
    SELECT s.user_id, s.question_id, s.received_at,
           (s.received_at AT TIME ZONE u.time_zone)::date
    FROM submissions s JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ${userId} AND s.question_id = ${questionId}
      AND s.purpose IN ('PRACTICE', 'MOCK') AND s.mode = 'SUBMIT' AND s.verdict = 'ACCEPTED'
    ORDER BY s.received_at LIMIT 1`;
  if (accepted) {
    // Keeps an existing solve unless this one is earlier (a rejudged older submission).
    await tx.execute(sql`
      INSERT INTO solves (user_id, question_id, solved_at, solved_on) ${earliest}
      ON CONFLICT (user_id, question_id) DO UPDATE
        SET solved_at = excluded.solved_at, solved_on = excluded.solved_on
        WHERE excluded.solved_at < solves.solved_at`);
  } else {
    // A rejudge may have taken an accept away: start again from what is still accepted.
    await tx.execute(
      sql`DELETE FROM solves WHERE user_id = ${userId} AND question_id = ${questionId}`,
    );
    await tx.execute(sql`
      INSERT INTO solves (user_id, question_id, solved_at, solved_on) ${earliest}
      ON CONFLICT DO NOTHING`);
  }
}

/**
 * Jobs that failed three times get JUDGE_ERROR, which costs nothing (JUDGE-6). Runs every
 * 10 s. A job still leased waits for its lease to end first.
 */
export async function failExhaustedJobs(db: Database): Promise<number> {
  const result = await db.execute(sql`
    WITH failed AS (
      DELETE FROM judge_jobs
      WHERE attempts >= ${MAX_ATTEMPTS}
        AND (lease_expires_at IS NULL OR lease_expires_at < now())
      RETURNING submission_id
    )
    UPDATE submissions SET
      status = 'DONE',
      verdict = 'JUDGE_ERROR',
      judged_at = now(),
      judge_note = coalesce(judge_note, 'No judge finished it after ${sql.raw(String(MAX_ATTEMPTS))} tries')
    FROM failed
    WHERE submissions.id = failed.submission_id
  `);
  return result.rowCount ?? 0;
}
