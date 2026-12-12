import { z } from 'zod';
import { signatureSchema } from '../harness/index.js';
import { difficultySchema, signatureOutSchema } from './questions.js';

export const questionTypeSchema = z.enum(['CODING', 'MCQ']);
export const questionStatusSchema = z.enum([
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'PUBLISHED',
  'ARCHIVED',
  'PRIVATE',
]);

const title = z
  .string()
  .trim()
  .min(3, 'Use at least 3 characters.')
  .max(120, 'Use at most 120 characters.');
const topic = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase words joined by hyphens, like hash-map.')
  .max(40);

export const createQuestionBodySchema = z
  .strictObject({
    type: questionTypeSchema,
    title,
    /** A contest or company account's own question, private to it. */
    workspaceId: z.uuid().optional(),
  })
  .meta({ id: 'CreateQuestion' });

export const updateQuestionBodySchema = z
  .strictObject({
    title: title.optional(),
    /** Markdown, up to 20,000 characters. */
    statement: z.string().max(20_000, 'Use at most 20,000 characters.').optional(),
    difficulty: difficultySchema.optional(),
    topics: z.array(topic).max(5, 'Choose at most 5 topics.').optional(),
    signature: signatureSchema.optional(),
    compare: z.enum(['EXACT', 'UNORDERED']).optional(),
    timeLimitMs: z.number().int().min(500).max(10_000).optional(),
    memoryLimitMb: z.number().int().min(64).max(512).optional(),
    hints: z.array(z.string().trim().min(1).max(2000)).max(5, 'Add at most 5 hints.').optional(),
    /** For an MCQ, the explanation shown after a test. */
    solution: z.string().max(20_000).nullable().optional(),
  })
  .meta({ id: 'UpdateQuestion' });

export const testBodySchema = z
  .strictObject({
    isSample: z.boolean(),
    args: z.array(z.unknown()),
    expected: z.unknown(),
    explanation: z.string().trim().max(1000).nullable().default(null),
  })
  .meta({ id: 'TestBody' });
export const updateTestBodySchema = z
  .strictObject({
    isSample: z.boolean().optional(),
    args: z.array(z.unknown()).optional(),
    expected: z.unknown().optional(),
    explanation: z.string().trim().max(1000).nullable().optional(),
  })
  .meta({ id: 'UpdateTest' });

export const optionsBodySchema = z
  .strictObject({
    options: z
      .array(
        z.strictObject({
          body: z.string().trim().min(1, 'Write the option.').max(2000),
          isCorrect: z.boolean(),
        }),
      )
      .min(2, 'Add at least 2 options.')
      .max(6, 'Add at most 6 options.')
      .refine((o) => o.some((x) => x.isCorrect), 'Mark at least one option correct.'),
  })
  .meta({ id: 'McqOptions' });

export const authoredTestSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    isSample: z.boolean(),
    args: z.array(z.unknown()),
    expected: z.unknown(),
    explanation: z.string().nullable(),
  })
  .meta({ id: 'AuthoredTest' });

export const reviewSchema = z
  .object({
    id: z.uuid(),
    reviewer: z.string().nullable(),
    decision: z.enum(['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']),
    comment: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'QuestionReview' });

export const authoredSummarySchema = z
  .object({
    id: z.uuid(),
    type: questionTypeSchema,
    status: questionStatusSchema,
    slug: z.string().nullable(),
    title: z.string(),
    difficulty: difficultySchema.nullable(),
    author: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AuthoredQuestionSummary' });

export const authoredQuestionSchema = authoredSummarySchema
  .extend({
    statement: z.string(),
    topics: z.array(z.string()),
    signature: signatureOutSchema.nullable(),
    compare: z.enum(['EXACT', 'UNORDERED']),
    timeLimitMs: z.number().int(),
    memoryLimitMb: z.number().int(),
    hints: z.array(z.string()),
    solution: z.string().nullable(),
    revision: z.number().int(),
    tests: z.array(authoredTestSchema),
    options: z.array(
      z.object({ position: z.number().int(), body: z.string(), isCorrect: z.boolean() }),
    ),
    reviews: z.array(reviewSchema),
    /** A reference solution was accepted on the current revision. */
    referenceAccepted: z.boolean(),
    canEdit: z.boolean(),
    /** Set for a contest or company account's own question. */
    workspaceId: z.uuid().nullable(),
    /** REQ-3: an account question whose events have all ended can be proposed as a copy. */
    canProposeCopy: z.boolean(),
    /** What still stops it from being proposed or published; empty when ready. */
    missing: z.array(z.string()),
  })
  .meta({ id: 'AuthoredQuestion' });

export const authoredListSchema = z
  .object({ questions: z.array(authoredSummarySchema) })
  .meta({ id: 'AuthoredQuestionList' });

export const authoringQuerySchema = z.strictObject({
  status: questionStatusSchema.optional(),
  workspaceId: z.uuid().optional(),
});
export const questionIdParamsSchema = z.object({ id: z.uuid() });
export const testIdParamsSchema = questionIdParamsSchema.extend({ testId: z.uuid() });

export const decisionBodySchema = z
  .strictObject({
    decision: z.enum(['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']),
    comment: z.string().trim().min(3, 'Say why, in a few words.').max(4000),
  })
  .meta({ id: 'ReviewDecision' });

export const reasonBodySchema = z
  .strictObject({ reason: z.string().trim().min(3, 'Say why, for the audit log.').max(500) })
  .meta({ id: 'Reason' });

export const importResultSchema = z
  .object({ added: z.number().int(), dryRun: z.boolean() })
  .meta({ id: 'TestImportResult' });
