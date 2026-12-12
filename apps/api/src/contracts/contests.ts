import { z } from 'zod';
import { eventKindSchema, scoringSchema } from './events.js';
import { questionDetailSchema } from './questions.js';

export const contestPhaseSchema = z.enum(['UPCOMING', 'RUNNING', 'ENDED']);

/** A published club or weekly contest as anyone sees it (docs/api-spec.md, section 7). */
export const contestSummarySchema = z
  .object({
    slug: z.string(),
    title: z.string(),
    kind: eventKindSchema.exclude(['HIRING']),
    /** The club running it; null for the weekly contest. */
    host: z.string().nullable(),
    scoring: scoringSchema,
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    phase: contestPhaseSchema,
    questionCount: z.int(),
    registered: z.int(),
    /** Null when there is no limit. */
    placesLeft: z.int().nullable(),
    /** Cancelled before the start (CON-6). */
    cancelled: z.boolean(),
  })
  .meta({ id: 'ContestSummary' });

export const contestListSchema = z
  .object({ contests: z.array(contestSummarySchema) })
  .meta({ id: 'ContestList' });

export const contestQuerySchema = z.object({
  phase: contestPhaseSchema.optional(),
  kind: z.enum(['CLUB', 'WEEKLY']).optional(),
});

export const registrationSchema = z
  .object({ attemptId: z.uuid(), registeredAt: z.iso.datetime() })
  .meta({ id: 'ContestRegistration' });

export const contestDetailSchema = contestSummarySchema
  .extend({
    description: z.string(),
    /** For the countdown; the browser's clock can be wrong. */
    serverTime: z.iso.datetime(),
    /** Null for guests and people who haven't registered. */
    registration: z.union([registrationSchema, z.null()]),
    /** True for the people who run it: they can't compete (CON-7). */
    organizer: z.boolean(),
  })
  .meta({ id: 'ContestDetail' });

export const contestQuestionSummarySchema = z
  .object({
    position: z.int(),
    title: z.string(),
    points: z.int(),
  })
  .meta({ id: 'ContestQuestionSummary' });

export const contestQuestionListSchema = z
  .object({ questions: z.array(contestQuestionSummarySchema) })
  .meta({ id: 'ContestQuestionList' });

/** One contest question: the coding screen's view without practice-only parts. */
export const contestQuestionSchema = questionDetailSchema
  .omit({
    id: true,
    slug: true,
    difficulty: true,
    topics: true,
    solved: true,
    hintCount: true,
    hasSolution: true,
  })
  .extend({ questionId: z.uuid(), position: z.int(), points: z.int() })
  .meta({ id: 'ContestQuestion' });

export const contestSlugParamsSchema = z.object({ slug: z.string().min(1).max(120) });
export const contestQuestionParamsSchema = contestSlugParamsSchema.extend({
  position: z.coerce.number().int().min(1).max(50),
});

export type ContestSummary = z.infer<typeof contestSummarySchema>;
export type ContestDetail = z.infer<typeof contestDetailSchema>;
