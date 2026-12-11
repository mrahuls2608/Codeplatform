import { z } from 'zod';

export const difficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);

const paramSchema = z.object({ name: z.string(), type: z.string() });
export const signatureOutSchema = z
  .object({ name: z.string(), params: z.array(paramSchema), returns: z.string() })
  .meta({ id: 'Signature' });

/** GET /questions (docs/api-spec.md, section 4). Filters combine (AC-PRAC-1.2). */
export const questionQuerySchema = z
  .strictObject({
    q: z.string().trim().max(100, 'Use at most 100 characters.').optional(),
    difficulty: difficultySchema.optional(),
    topic: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{1,40}$/, 'Choose a topic from the list.')
      .optional(),
    /** Signed-in people only. */
    solved: z.enum(['yes', 'no']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
  })
  .meta({ id: 'QuestionQuery' });

export const questionSummarySchema = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    title: z.string(),
    difficulty: difficultySchema,
    topics: z.array(z.string()),
    /** Null for guests. */
    solved: z.boolean().nullable(),
  })
  .meta({ id: 'QuestionSummary' });

export const questionListSchema = z
  .object({
    questions: z.array(questionSummarySchema),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  })
  .meta({ id: 'QuestionList' });

export const questionDetailSchema = questionSummarySchema
  .extend({
    /** Markdown. The page renders it as text, never as HTML (AC-PRAC-2.2). */
    statement: z.string(),
    signature: signatureOutSchema,
    samples: z.array(
      z.object({
        args: z.array(z.unknown()),
        expected: z.unknown(),
        explanation: z.string().nullable(),
      }),
    ),
    starterCode: z.object({
      C: z.string(),
      CPP: z.string(),
      JAVA: z.string(),
      PYTHON: z.string(),
      JAVASCRIPT: z.string(),
      TYPESCRIPT: z.string(),
    }),
    timeLimitMs: z.number().int(),
    memoryLimitMb: z.number().int(),
    compare: z.enum(['EXACT', 'UNORDERED']),
    hintCount: z.number().int(),
    hasSolution: z.boolean(),
  })
  .meta({ id: 'QuestionDetail' });

export const topicListSchema = z
  .object({ topics: z.array(z.object({ topic: z.string(), count: z.number().int() })) })
  .meta({ id: 'TopicList' });

export const slugParamsSchema = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/) });
export const hintParamsSchema = slugParamsSchema.extend({
  number: z.coerce.number().int().min(1).max(20),
});

export const hintSchema = z
  .object({ number: z.number().int(), of: z.number().int(), text: z.string() })
  .meta({ id: 'Hint' });
export const solutionSchema = z.object({ text: z.string() }).meta({ id: 'Solution' });
