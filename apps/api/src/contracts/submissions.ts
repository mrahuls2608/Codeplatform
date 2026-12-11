import { z } from 'zod';

export const languageSchema = z.enum(['JAVASCRIPT', 'TYPESCRIPT', 'PYTHON', 'JAVA', 'C', 'CPP']);
export const modeSchema = z.enum(['RUN', 'SUBMIT']);
export const verdictSchema = z.enum([
  'ACCEPTED',
  'WRONG_ANSWER',
  'TIME_LIMIT',
  'MEMORY_LIMIT',
  'OUTPUT_LIMIT',
  'RUNTIME_ERROR',
  'COMPILE_ERROR',
  'JUDGE_ERROR',
]);

const MAX_CODE_BYTES = 65_536;

/** POST /submissions (docs/api-spec.md, section 5). */
export const createSubmissionBodySchema = z
  .strictObject({
    questionId: z.uuid('Choose a question.'),
    attemptId: z.uuid().nullable().default(null),
    reference: z.boolean().default(false),
    mode: modeSchema,
    language: languageSchema,
    code: z
      .string()
      .refine((code) => Buffer.byteLength(code) <= MAX_CODE_BYTES, 'Code can be at most 64 KB.')
      .refine((code) => code.trim().length > 0, 'Write some code first.'),
  })
  .meta({ id: 'CreateSubmission' });

export const idempotencyHeaderSchema = z.uuid('Send an Idempotency-Key header with a UUID.');

/** A test's result. Hidden tests have only position, isSample, verdict and timeMs (JUDGE-4). */
export const submissionTestSchema = z
  .object({
    position: z.number().int(),
    isSample: z.boolean(),
    verdict: verdictSchema,
    timeMs: z.number().int().nullable(),
    args: z.array(z.unknown()).optional(),
    expected: z.unknown().optional(),
    returned: z.unknown().optional(),
    printed: z.string().nullable().optional(),
    errorText: z.string().nullable().optional(),
  })
  .meta({ id: 'SubmissionTest' });

export const submissionSummarySchema = z
  .object({
    id: z.uuid(),
    questionId: z.uuid(),
    attemptId: z.uuid().nullable(),
    mode: modeSchema,
    language: languageSchema,
    status: z.enum(['QUEUED', 'RUNNING', 'DONE']),
    verdict: verdictSchema.nullable(),
    /** While it runs, this shows progress. */
    testsPassed: z.number().int(),
    testsTotal: z.number().int(),
    timeMs: z.number().int().nullable(),
    memoryKb: z.number().int().nullable(),
    receivedAt: z.iso.datetime(),
    judgedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'SubmissionSummary' });

export const submissionSchema = submissionSummarySchema
  .extend({
    code: z.string(),
    compileOutput: z.string().nullable(),
    tests: z.array(submissionTestSchema),
  })
  .meta({ id: 'Submission' });

export const submissionListSchema = z
  .object({
    submissions: z.array(submissionSummarySchema),
    nextCursor: z.uuid().nullable(),
    /** Titles of the questions on this page, so a history can name them. */
    questions: z.array(z.object({ id: z.uuid(), title: z.string(), slug: z.string().nullable() })),
  })
  .meta({ id: 'SubmissionList' });

export const submissionQuerySchema = z
  .strictObject({
    questionId: z.uuid().optional(),
    attemptId: z.uuid().optional(),
    mode: modeSchema.optional(),
    before: z.uuid('This page link is not valid.').optional(),
  })
  .meta({ id: 'SubmissionQuery' });

export const submissionIdParamsSchema = z.object({ id: z.uuid() });
