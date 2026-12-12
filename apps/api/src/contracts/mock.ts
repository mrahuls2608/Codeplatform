import { z } from 'zod';
import { questionDetailSchema } from './questions.js';

const difficulty = z.enum(['EASY', 'MEDIUM', 'HARD']);

/** What a person chooses for a mock test (MOCK-1, PRD 6.5). */
export const mockSettingsSchema = z
  .strictObject({
    minutes: z.number().int().min(15, 'At least 15 minutes.').max(180, 'At most 180 minutes.'),
    codingCount: z.number().int().min(0).max(3, 'At most 3 coding questions.'),
    mcqCount: z.number().int().min(0).max(30, 'At most 30 MCQs.'),
    difficulty: difficulty.nullable().default(null),
    topics: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      )
      .max(5, 'Choose at most 5 topics.')
      .default([]),
  })
  .refine((s) => s.codingCount + s.mcqCount >= 1, {
    message: 'Choose at least one question.',
    path: ['mcqCount'],
  })
  .meta({ id: 'MockSettings' });

export const mockCheckSchema = z
  .object({
    coding: z.object({ wanted: z.number().int(), available: z.number().int() }),
    mcq: z.object({ wanted: z.number().int(), available: z.number().int() }),
  })
  .meta({ id: 'MockCheck' });

export const attemptIdParamsSchema = z.object({ id: z.uuid() });
export const answerParamsSchema = z.object({ id: z.uuid(), questionId: z.uuid() });

export const answerBodySchema = z
  .strictObject({
    chosen: z
      .array(z.number().int().min(1).max(6))
      .max(6)
      .refine((c) => new Set(c).size === c.length, 'Choose each option once.'),
  })
  .meta({ id: 'AnswerBody' });

export const activityBodySchema = z
  .strictObject({
    questionId: z.uuid(),
    /** Seconds since the last report, while the question was on screen. */
    seconds: z.number().int().min(0).max(300),
    /**
     * Hiring tests only (HIRE-4): tab switches and pastes since the last report.
     * A paste sends its length, never its text.
     */
    signals: z
      .array(
        z.strictObject({
          kind: z.enum(['TAB_HIDDEN', 'PASTE']),
          size: z.number().int().min(0).max(1_000_000).optional(),
        }),
      )
      .max(50)
      .optional(),
  })
  .meta({ id: 'ActivityBody' });

export const notesBodySchema = z
  .strictObject({ notes: z.string().max(5000, 'Use at most 5,000 characters.') })
  .meta({ id: 'NotesBody' });

const mcqViewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  difficulty: difficulty,
  statement: z.string(),
  /** More than one option is right: choose all that apply. */
  multiple: z.boolean(),
  options: z.array(z.object({ position: z.number().int(), body: z.string() })),
});

/** One question of an attempt. MCQs never say which options are right (AC-MOCK-4.2). */
export const attemptQuestionSchema = z
  .object({
    position: z.number().int(),
    points: z.number().int(),
    type: z.enum(['CODING', 'MCQ']),
    coding: questionDetailSchema.nullable(),
    mcq: mcqViewSchema.nullable(),
  })
  .meta({ id: 'AttemptQuestion' });

export const attemptSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['MOCK', 'CONTEST', 'HIRING']),
    startedAt: z.iso.datetime(),
    deadlineAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    /** The server's clock, so the timer is right even when the device clock is not. */
    serverTime: z.iso.datetime(),
    questions: z.array(attemptQuestionSchema),
    answers: z.array(
      z.object({
        questionId: z.uuid(),
        chosen: z.array(z.number().int()),
        secondsSpent: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'Attempt' });

export const mockSummarySchema = z
  .object({
    id: z.uuid(),
    startedAt: z.iso.datetime(),
    deadlineAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    minutes: z.number().int(),
    questionCount: z.number().int(),
    /** Null while the test is running. */
    score: z.number().int().nullable(),
    maxScore: z.number().int(),
  })
  .meta({ id: 'MockSummary' });

export const mockListSchema = z
  .object({ mocks: z.array(mockSummarySchema) })
  .meta({ id: 'MockList' });

export const reportSchema = z
  .object({
    id: z.uuid(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    secondsUsed: z.number().int(),
    score: z.number().int(),
    maxScore: z.number().int(),
    notes: z.string(),
    questions: z.array(
      z.object({
        position: z.number().int(),
        questionId: z.uuid(),
        type: z.enum(['CODING', 'MCQ']),
        title: z.string(),
        slug: z.string().nullable(),
        difficulty: difficulty,
        points: z.number().int(),
        earned: z.number().int(),
        secondsSpent: z.number().int(),
        /** Coding: Submits sent before the deadline, and the verdict that counted. */
        submits: z.number().int().nullable(),
        verdict: z.string().nullable(),
        /** MCQ: every option with whether it was right and chosen, and the explanation. */
        options: z
          .array(
            z.object({
              position: z.number().int(),
              body: z.string(),
              isCorrect: z.boolean(),
              chosen: z.boolean(),
            }),
          )
          .nullable(),
        explanation: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'MockReport' });
