import { z } from 'zod';
import { languageSchema, modeSchema, verdictSchema } from './submissions.js';

/**
 * The judge endpoints (docs/api-spec.md, section 14). The judge keeps its own copy of
 * these shapes (D-19); `tests/api/judge.test.ts` checks the two agree on examples.
 */

/** What a judge gets when it claims a job: the full program and everything needed to judge it. */
export const claimedJobSchema = z
  .object({
    submissionId: z.uuid(),
    leaseToken: z.uuid(),
    /** 1 for the first try. */
    attempt: z.number().int(),
    mode: modeSchema,
    language: languageSchema,
    /** The person's code inside the harness wrapper. */
    program: z.string(),
    /** The file name the compiler expects, such as Main.java. */
    sourceFile: z.string(),
    /** The result follows this line in standard output. */
    marker: z.string(),
    /** The return type, so the judge can read the result. */
    returns: z.string(),
    compare: z.enum(['EXACT', 'UNORDERED']),
    timeLimitMs: z.number().int(),
    memoryLimitMb: z.number().int(),
    questionId: z.uuid(),
    revision: z.number().int(),
    /** Run uses the samples only. */
    samplesOnly: z.boolean(),
    /** Submit stops at the first failed test (JUDGE-2). */
    stopAtFirstFailure: z.boolean(),
  })
  .meta({ id: 'JudgeClaimedJob' });

export const judgeTestsQuerySchema = z.strictObject({ revision: z.coerce.number().int().min(1) });

export const judgeTestsSchema = z
  .object({
    revision: z.number().int(),
    /** Samples first, then hidden tests, each in position order. */
    tests: z.array(
      z.object({
        position: z.number().int(),
        isSample: z.boolean(),
        /** The arguments, already written in the wrapper's input format. */
        stdin: z.string(),
        expected: z.unknown(),
      }),
    ),
  })
  .meta({ id: 'JudgeTests' });

const leaseToken = z.uuid();

export const heartbeatBodySchema = z.strictObject({
  leaseToken,
  testsPassed: z.number().int().min(0).max(1000),
});

export const releaseBodySchema = z.strictObject({
  leaseToken,
  reason: z.string().trim().min(1).max(200),
});

const MAX_TEXT = 8_192;

export const resultBodySchema = z
  .strictObject({
    leaseToken,
    verdict: verdictSchema,
    timeMs: z.number().int().min(0).nullable(),
    memoryKb: z.number().int().min(0).nullable(),
    compileOutput: z
      .string()
      .max(MAX_TEXT * 4)
      .nullable(),
    tests: z
      .array(
        z.strictObject({
          position: z.number().int().min(1),
          verdict: verdictSchema,
          timeMs: z.number().int().min(0).nullable(),
          memoryKb: z.number().int().min(0).nullable(),
          /** Only sent for samples. The API drops anything sent for a hidden test. */
          returned: z.unknown().optional(),
          printed: z.string().max(MAX_TEXT).nullable().optional(),
          errorText: z.string().max(MAX_TEXT).nullable().optional(),
        }),
      )
      .max(1000),
  })
  .meta({ id: 'JudgeResult' });

export const submissionIdParamsSchema = z.object({ submissionId: z.uuid() });
export const questionIdParamsSchema = z.object({ id: z.uuid() });
