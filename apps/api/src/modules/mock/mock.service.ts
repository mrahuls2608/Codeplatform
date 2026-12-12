import { and, arrayOverlaps, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  attemptSchema,
  mockCheckSchema,
  mockListSchema,
  mockSettingsSchema,
  reportSchema,
} from '../../contracts/mock.js';
import type { Database, Transaction } from '../../db/client.js';
import {
  attemptAnswers,
  attemptQuestions,
  attempts,
  mcqOptions,
  questions,
  solves,
  submissions,
  tests,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { databaseError, type SessionUser } from '../auth/index.js';
import { recordSignals } from '../hiring/signals.js';
import { codingDetail } from '../questions/questions.service.js';

type Settings = z.output<typeof mockSettingsSchema>;
type Attempt = typeof attempts.$inferSelect;
type Db = Database | Transaction;

/** Points per question in a mock test (PRD 6.3). */
const codingPoints = { EASY: 10, MEDIUM: 20, HARD: 30 } as const;
const MCQ_POINTS = 2;

const notFound = () => new AppError('NOT_FOUND', "This test doesn't exist.");

/** A test whose time ran out is finished at its deadline (MOCK-3). */
export async function closeExpired(db: Db, userId: string) {
  await db
    .update(attempts)
    .set({ finishedAt: attempts.deadlineAt })
    .where(
      and(
        eq(attempts.userId, userId),
        isNull(attempts.finishedAt),
        sql`${attempts.deadlineAt} <= now()`,
      ),
    );
}

const isOver = (a: Attempt) =>
  a.finishedAt !== null || (a.deadlineAt !== null && a.deadlineAt.getTime() <= Date.now());

/** The person's own attempt; anyone else's is "not found". */
export async function ownAttempt(db: Db, userId: string, id: string): Promise<Attempt> {
  await closeExpired(db, userId);
  const [row] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, id), eq(attempts.userId, userId)));
  if (!row) throw notFound();
  return row;
}

/** An attempt that still takes answers and submissions (AC-MOCK-3.2). */
export async function openAttempt(db: Db, userId: string, id: string): Promise<Attempt> {
  const attempt = await ownAttempt(db, userId, id);
  if (isOver(attempt)) throw new AppError('ATTEMPT_FINISHED', 'This test has ended.');
  return attempt;
}

/** Is the person in a running test that includes this question? (PRAC-4, AC-PRAC-4.2) */
export async function beingTested(db: Db, userId: string, questionId: string): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT 1 FROM ${attempts} a JOIN ${attemptQuestions} q ON q.attempt_id = a.id
    WHERE a.user_id = ${userId} AND q.question_id = ${questionId}
      AND a.finished_at IS NULL AND a.deadline_at > now()
    LIMIT 1`);
  return result.rows.length > 0;
}

function matching(type: 'CODING' | 'MCQ', s: Settings): SQL {
  const filters: (SQL | undefined)[] = [
    eq(questions.type, type),
    eq(questions.status, 'PUBLISHED'),
    isNull(questions.workspaceId),
  ];
  if (s.difficulty) filters.push(eq(questions.difficulty, s.difficulty));
  if (s.topics.length > 0) filters.push(arrayOverlaps(questions.topics, s.topics));
  filters.push(
    type === 'CODING'
      ? sql`EXISTS (SELECT 1 FROM ${tests} WHERE ${tests.questionId} = ${questions.id})`
      : sql`EXISTS (SELECT 1 FROM ${mcqOptions} WHERE ${mcqOptions.questionId} = ${questions.id})`,
  );
  return and(...filters)!;
}

/** Coding questions the person hasn't solved (MOCK-2). */
const unsolved = (userId: string) =>
  sql`NOT EXISTS (SELECT 1 FROM ${solves} WHERE ${solves.userId} = ${userId} AND ${solves.questionId} = ${questions.id})`;

/** When the person last had this MCQ in a mock test; never seen comes first (MOCK-2). */
const lastSeen = (userId: string) => sql`(
  SELECT max(a.created_at) FROM ${attemptQuestions} aq JOIN ${attempts} a ON a.id = aq.attempt_id
  WHERE aq.question_id = ${questions.id} AND a.user_id = ${userId}) ASC NULLS FIRST`;

export async function checkMock(
  db: Database,
  user: SessionUser,
  s: Settings,
): Promise<z.infer<typeof mockCheckSchema>> {
  const [coding, mcq] = await Promise.all([
    db.$count(questions, and(matching('CODING', s), unsolved(user.id))),
    db.$count(questions, matching('MCQ', s)),
  ]);
  return {
    coding: { wanted: s.codingCount, available: coding },
    mcq: { wanted: s.mcqCount, available: mcq },
  };
}

/** Chooses the questions and starts the clock (MOCK-1, MOCK-2). */
export async function startMock(db: Database, user: SessionUser, s: Settings) {
  await closeExpired(db, user.id);
  const [coding, mcq] = await Promise.all([
    db
      .select({ id: questions.id, difficulty: questions.difficulty })
      .from(questions)
      .where(and(matching('CODING', s), unsolved(user.id)))
      .orderBy(sql`random()`)
      .limit(s.codingCount),
    db
      .select({ id: questions.id, difficulty: questions.difficulty })
      .from(questions)
      .where(matching('MCQ', s))
      .orderBy(lastSeen(user.id), sql`random()`)
      .limit(s.mcqCount),
  ]);
  if (coding.length < s.codingCount || mcq.length < s.mcqCount)
    throw new AppError(
      'NOT_ENOUGH_QUESTIONS',
      `Only ${coding.length} unsolved coding ${coding.length === 1 ? 'question' : 'questions'} and ${mcq.length} ${mcq.length === 1 ? 'MCQ' : 'MCQs'} match. Choose fewer, or widen the difficulty and topics.`,
    );

  try {
    const id = await db.transaction(async (tx) => {
      const [attempt] = await tx
        .insert(attempts)
        .values({
          kind: 'MOCK',
          userId: user.id,
          settings: s,
          startedAt: sql`now()`,
          deadlineAt: sql`now() + make_interval(mins => ${s.minutes})`,
        })
        .returning({ id: attempts.id });
      const chosen = [
        ...coding.map((q) => ({ id: q.id, points: codingPoints[q.difficulty!] })),
        ...mcq.map((q) => ({ id: q.id, points: MCQ_POINTS })),
      ];
      await tx.insert(attemptQuestions).values(
        chosen.map((q, i) => ({
          attemptId: attempt!.id,
          questionId: q.id,
          position: i + 1,
          points: q.points,
        })),
      );
      return attempt!.id;
    });
    return viewAttempt(db, user, id);
  } catch (error) {
    if (databaseError(error)?.constraint === 'attempts_one_mock_key')
      throw new AppError('MOCK_RUNNING', 'You already have a mock test running. Finish it first.');
    throw error;
  }
}

/** The test screen: questions without answers, saved choices and the clock (MOCK-3). */
export async function viewAttempt(
  db: Database,
  user: SessionUser,
  id: string,
): Promise<z.infer<typeof attemptSchema>> {
  const attempt = await ownAttempt(db, user.id, id);
  const rows = await db
    .select({ aq: attemptQuestions, q: questions })
    .from(attemptQuestions)
    .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
    .where(eq(attemptQuestions.attemptId, attempt.id))
    .orderBy(asc(attemptQuestions.position));
  const mcqIds = rows.filter((r) => r.q.type === 'MCQ').map((r) => r.q.id);
  const options =
    mcqIds.length === 0
      ? []
      : await db
          .select()
          .from(mcqOptions)
          .where(inArray(mcqOptions.questionId, mcqIds))
          .orderBy(asc(mcqOptions.position));
  const answers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attempt.id));

  const questionsOut = await Promise.all(
    rows.map(async ({ aq, q }) => {
      const own = options.filter((o) => o.questionId === q.id);
      const detail = q.type === 'CODING' ? await codingDetail(db, user.id, q) : null;
      return {
        position: aq.position,
        points: aq.points,
        type: q.type,
        coding:
          detail && attempt.kind !== 'MOCK'
            ? {
                ...detail,
                // Company questions have no slug or difficulty; candidates see no hints (HIRE-6).
                slug: q.slug ?? `q-${q.id}`,
                difficulty: q.difficulty ?? 'MEDIUM',
                solved: null,
                hintCount: 0,
                hasSolution: false,
              }
            : detail,
        mcq:
          q.type === 'MCQ'
            ? {
                id: q.id,
                title: q.title,
                difficulty: q.difficulty ?? 'MEDIUM',
                statement: q.statement,
                multiple: own.filter((o) => o.isCorrect).length > 1,
                options: own.map((o) => ({ position: o.position, body: o.body })),
              }
            : null,
      };
    }),
  );
  return {
    id: attempt.id,
    kind: attempt.kind,
    startedAt: attempt.startedAt!.toISOString(),
    deadlineAt: attempt.deadlineAt!.toISOString(),
    finishedAt: attempt.finishedAt?.toISOString() ?? null,
    serverTime: new Date().toISOString(),
    questions: questionsOut,
    answers: answers.map((a) => ({
      questionId: a.questionId,
      chosen: a.chosen,
      secondsSpent: a.secondsSpent,
    })),
  };
}

async function inAttempt(db: Db, attemptId: string, questionId: string) {
  const [row] = await db
    .select({ type: questions.type })
    .from(attemptQuestions)
    .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
    .where(
      and(eq(attemptQuestions.attemptId, attemptId), eq(attemptQuestions.questionId, questionId)),
    );
  if (!row) throw new AppError('NOT_FOUND', 'This question is not in the test.');
  return row.type;
}

/** Saves an MCQ choice. Refused once the test is over (AC-MOCK-3.2). */
export async function saveAnswer(
  db: Database,
  user: SessionUser,
  id: string,
  questionId: string,
  chosen: number[],
) {
  const attempt = await openAttempt(db, user.id, id);
  if ((await inAttempt(db, attempt.id, questionId)) !== 'MCQ')
    throw new AppError('VALIDATION_FAILED', 'Only multiple-choice answers are saved this way.');
  const positions = new Set(
    (
      await db
        .select({ p: mcqOptions.position })
        .from(mcqOptions)
        .where(eq(mcqOptions.questionId, questionId))
    ).map((o) => o.p),
  );
  if (chosen.some((c) => !positions.has(c)))
    throw new AppError('VALIDATION_FAILED', 'Choose one of the options shown.');
  const sorted = [...chosen].sort((a, b) => a - b);
  await db
    .insert(attemptAnswers)
    .values({ attemptId: attempt.id, questionId, chosen: sorted })
    .onConflictDoUpdate({
      target: [attemptAnswers.attemptId, attemptAnswers.questionId],
      set: { chosen: sorted, updatedAt: sql`now()` },
    });
}

/** Adds time spent on a question, for the report (MOCK-4). */
export async function addActivity(
  db: Database,
  user: SessionUser,
  id: string,
  questionId: string,
  seconds: number,
  signals: { kind: 'TAB_HIDDEN' | 'PASTE'; size?: number | undefined }[] = [],
) {
  const attempt = await openAttempt(db, user.id, id);
  await inAttempt(db, attempt.id, questionId);
  if (seconds > 0)
    await db
      .insert(attemptAnswers)
      .values({ attemptId: attempt.id, questionId, secondsSpent: seconds })
      .onConflictDoUpdate({
        target: [attemptAnswers.attemptId, attemptAnswers.questionId],
        set: { secondsSpent: sql`${attemptAnswers.secondsSpent} + ${seconds}` },
      });
  await recordSignals(
    db,
    attempt,
    signals.map((s) => ({ ...s, questionId })),
  );
}

export async function finishAttempt(db: Database, user: SessionUser, id: string) {
  const attempt = await ownAttempt(db, user.id, id);
  if (!isOver(attempt))
    await db
      .update(attempts)
      .set({ finishedAt: sql`least(now(), ${attempts.deadlineAt})` })
      .where(and(eq(attempts.id, attempt.id), isNull(attempts.finishedAt)));
}

/**
 * Marks a test: a coding question counts when a Submit sent before the end is accepted,
 * even if it was judged later (AC-MOCK-3.3); an MCQ counts when exactly the right options
 * were chosen (PRD 6.3).
 */
export async function marking(db: Db, attempt: Attempt) {
  const end = attempt.finishedAt ?? attempt.deadlineAt!;
  const rows = await db
    .select({ aq: attemptQuestions, q: questions })
    .from(attemptQuestions)
    .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
    .where(eq(attemptQuestions.attemptId, attempt.id))
    .orderBy(asc(attemptQuestions.position));
  const ids = rows.map((r) => r.q.id);
  const [answers, options, sent] = await Promise.all([
    db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, attempt.id)),
    ids.length === 0
      ? []
      : db
          .select()
          .from(mcqOptions)
          .where(inArray(mcqOptions.questionId, ids))
          .orderBy(asc(mcqOptions.position)),
    db
      .select({
        questionId: submissions.questionId,
        verdict: submissions.verdict,
        receivedAt: submissions.receivedAt,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.attemptId, attempt.id),
          eq(submissions.mode, 'SUBMIT'),
          sql`${submissions.receivedAt} <= ${end}`,
        ),
      )
      .orderBy(asc(submissions.receivedAt)),
  ]);

  return rows.map(({ aq, q }) => {
    const answer = answers.find((a) => a.questionId === q.id);
    if (q.type === 'CODING') {
      const own = sent.filter((s) => s.questionId === q.id);
      const accepted = own.some((s) => s.verdict === 'ACCEPTED');
      const pending = own.some((s) => s.verdict === null);
      return {
        aq,
        q,
        secondsSpent: answer?.secondsSpent ?? 0,
        earned: accepted ? aq.points : 0,
        submits: own.length,
        verdict: accepted ? 'ACCEPTED' : pending ? 'PENDING' : (own.at(-1)?.verdict ?? null),
        options: null,
      };
    }
    const chosen = answer?.chosen ?? [];
    const own = options.filter((o) => o.questionId === q.id);
    const right = own.filter((o) => o.isCorrect).map((o) => o.position);
    const exact = right.length === chosen.length && right.every((p) => chosen.includes(p));
    return {
      aq,
      q,
      secondsSpent: answer?.secondsSpent ?? 0,
      earned: exact ? aq.points : 0,
      submits: null,
      verdict: null,
      options: own.map((o) => ({
        position: o.position,
        body: o.body,
        isCorrect: o.isCorrect,
        chosen: chosen.includes(o.position),
      })),
    };
  });
}

/** The report, once the test is over (MOCK-4). Right answers appear only here (AC-MOCK-4.2). */
export async function reportOf(
  db: Database,
  user: SessionUser,
  id: string,
): Promise<z.infer<typeof reportSchema>> {
  const attempt = await ownAttempt(db, user.id, id);
  if (attempt.kind !== 'MOCK') throw notFound();
  if (!isOver(attempt)) throw new AppError('NOT_ALLOWED', 'The report opens when the test ends.');
  const marked = await marking(db, attempt);
  const finishedAt = attempt.finishedAt ?? attempt.deadlineAt!;
  return {
    id: attempt.id,
    startedAt: attempt.startedAt!.toISOString(),
    finishedAt: finishedAt.toISOString(),
    secondsUsed: Math.round((finishedAt.getTime() - attempt.startedAt!.getTime()) / 1000),
    score: marked.reduce((n, m) => n + m.earned, 0),
    maxScore: marked.reduce((n, m) => n + m.aq.points, 0),
    notes: attempt.notes ?? '',
    questions: marked.map((m) => ({
      position: m.aq.position,
      questionId: m.q.id,
      type: m.q.type,
      title: m.q.title,
      slug: m.q.status === 'PUBLISHED' && m.q.type === 'CODING' ? m.q.slug : null,
      difficulty: m.q.difficulty!,
      points: m.aq.points,
      earned: m.earned,
      secondsSpent: m.secondsSpent,
      submits: m.submits,
      verdict: m.verdict,
      options: m.options,
      explanation: m.q.type === 'MCQ' ? m.q.solution : null,
    })),
  };
}

export async function saveNotes(db: Database, user: SessionUser, id: string, notes: string) {
  const attempt = await ownAttempt(db, user.id, id);
  if (attempt.kind !== 'MOCK') throw notFound();
  await db.update(attempts).set({ notes }).where(eq(attempts.id, attempt.id));
}

/** Past and running mock tests with scores, newest first (MOCK-5). */
export async function listMocks(
  db: Database,
  user: SessionUser,
): Promise<z.infer<typeof mockListSchema>> {
  await closeExpired(db, user.id);
  const rows = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.userId, user.id), eq(attempts.kind, 'MOCK')))
    .orderBy(desc(attempts.createdAt))
    .limit(100);
  const mocks = await Promise.all(
    rows.map(async (a) => {
      const marked = await marking(db, a);
      return {
        id: a.id,
        startedAt: a.startedAt!.toISOString(),
        deadlineAt: a.deadlineAt!.toISOString(),
        finishedAt: a.finishedAt?.toISOString() ?? null,
        minutes: a.settings?.minutes ?? 0,
        questionCount: marked.length,
        score: isOver(a) ? marked.reduce((n, m) => n + m.earned, 0) : null,
        maxScore: marked.reduce((n, m) => n + m.aq.points, 0),
      };
    }),
  );
  return { mocks };
}
