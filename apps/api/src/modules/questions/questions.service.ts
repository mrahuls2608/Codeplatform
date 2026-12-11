import { and, arrayContains, asc, count, eq, ilike, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  questionDetailSchema,
  questionListSchema,
  questionQuerySchema,
} from '../../contracts/questions.js';
import type { Database } from '../../db/client.js';
import { questions, solves, tests } from '../../db/schema/index.js';
import { languages, signatureSchema, starterCode } from '../../harness/index.js';
import { AppError } from '../../http/errors.js';
import { beingTested } from '../mock/mock.service.js';

const PAGE_SIZE = 50;

const notFound = () => new AppError('NOT_FOUND', "This question doesn't exist.");

/** Escapes % and _ so a search is literal. */
const like = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const solvedBy = (userId: string) =>
  sql<boolean>`EXISTS (SELECT 1 FROM ${solves} WHERE ${solves.userId} = ${userId} AND ${solves.questionId} = ${questions.id})`;

/** Published coding questions only (AC-PRAC-1.1). */
const published = and(eq(questions.status, 'PUBLISHED'), eq(questions.type, 'CODING'));

export async function listQuestions(
  db: Database,
  userId: string | null,
  query: z.output<typeof questionQuerySchema>,
): Promise<z.infer<typeof questionListSchema>> {
  const filters: (SQL | undefined)[] = [published];
  if (query.q) filters.push(ilike(questions.title, like(query.q)));
  if (query.difficulty) filters.push(eq(questions.difficulty, query.difficulty));
  if (query.topic) filters.push(arrayContains(questions.topics, [query.topic]));
  if (query.solved && userId)
    filters.push(query.solved === 'yes' ? solvedBy(userId) : sql`NOT ${solvedBy(userId)}`);
  const where = and(...filters);

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: questions.id,
        slug: questions.slug,
        title: questions.title,
        difficulty: questions.difficulty,
        topics: questions.topics,
        solved: userId ? solvedBy(userId) : sql<null>`NULL`,
      })
      .from(questions)
      .where(where)
      .orderBy(asc(questions.createdAt), asc(questions.id))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(questions).where(where),
  ]);
  return {
    questions: rows.map((r) => ({
      id: r.id,
      slug: r.slug!,
      title: r.title,
      difficulty: r.difficulty!,
      topics: r.topics,
      solved: r.solved,
    })),
    total: totalRow?.n ?? 0,
    page: query.page,
    pageSize: PAGE_SIZE,
  };
}

/** Topics of published coding questions, with how many use each. */
export async function listTopics(db: Database): Promise<{ topic: string; count: number }[]> {
  const result = await db.execute<{ topic: string; count: number }>(sql`
    SELECT topic, count(*)::int AS count
    FROM ${questions}, unnest(${questions.topics}) AS topic
    WHERE ${questions.status} = 'PUBLISHED' AND ${questions.type} = 'CODING'
    GROUP BY topic ORDER BY topic
  `);
  return result.rows.map((r) => ({ topic: r.topic, count: Number(r.count) }));
}

async function publishedBySlug(db: Database, slug: string) {
  const [question] = await db
    .select()
    .from(questions)
    .where(and(published, eq(questions.slug, slug)));
  if (!question) throw notFound();
  return question;
}

/** Statement, signature, samples, limits and starter code in every language (PRAC-2). */
export async function findQuestion(
  db: Database,
  userId: string | null,
  slug: string,
): Promise<z.infer<typeof questionDetailSchema>> {
  return codingDetail(db, userId, await publishedBySlug(db, slug));
}

/** The coding screen's view of one question; mock tests use it too. */
export async function codingDetail(
  db: Database,
  userId: string | null,
  question: typeof questions.$inferSelect,
): Promise<z.infer<typeof questionDetailSchema>> {
  const signature = signatureSchema.parse(question.signature);
  const samples = await db
    .select({ args: tests.args, expected: tests.expected, explanation: tests.explanation })
    .from(tests)
    .where(and(eq(tests.questionId, question.id), eq(tests.isSample, true)))
    .orderBy(asc(tests.position));
  const solved = userId
    ? (await db.$count(
        solves,
        and(eq(solves.userId, userId), eq(solves.questionId, question.id)),
      )) > 0
    : null;
  return {
    id: question.id,
    slug: question.slug!,
    title: question.title,
    difficulty: question.difficulty!,
    topics: question.topics,
    solved,
    statement: question.statement,
    signature,
    samples,
    starterCode: Object.fromEntries(languages.map((l) => [l, starterCode(signature, l)])) as Record<
      (typeof languages)[number],
      string
    >,
    timeLimitMs: question.timeLimitMs,
    memoryLimitMb: question.memoryLimitMb,
    compare: question.compare,
    hintCount: question.hints.length,
    hasSolution: Boolean(question.solution),
  };
}

/** Refused while the person is in a test that includes the question (AC-PRAC-4.2). */
async function notWhileTested(db: Database, userId: string, questionId: string) {
  if (await beingTested(db, userId, questionId))
    throw new AppError('BEING_TESTED', 'Hints and solutions open when your test ends.');
}

/** Hints, one at a time (PRAC-4). */
export async function findHint(db: Database, userId: string, slug: string, number: number) {
  const question = await publishedBySlug(db, slug);
  await notWhileTested(db, userId, question.id);
  const text = question.hints[number - 1];
  if (text === undefined) throw new AppError('NOT_FOUND', "This hint doesn't exist.");
  return { number, of: question.hints.length, text };
}

export async function findSolution(db: Database, userId: string, slug: string) {
  const question = await publishedBySlug(db, slug);
  await notWhileTested(db, userId, question.id);
  if (!question.solution) throw new AppError('NOT_FOUND', 'This question has no written solution.');
  return { text: question.solution };
}
