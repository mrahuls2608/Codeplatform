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

export const leaderboardCellSchema = z
  .object({
    position: z.int(),
    /** Seconds from the start to the accepted Submit; null when unsolved. */
    solvedSeconds: z.int().nullable(),
    wrongAttempts: z.int(),
    /** A Submit here is still waiting for its verdict. */
    pending: z.boolean(),
  })
  .meta({ id: 'LeaderboardCell' });

export const leaderboardRowSchema = z
  .object({
    rank: z.int(),
    username: z.string(),
    solved: z.int(),
    /** Points and time only. */
    points: z.int().nullable(),
    /** Solved and penalty only, in minutes. */
    penalty: z.int().nullable(),
    /** Points and time only: when the last points were added. */
    lastSolvedSeconds: z.int().nullable(),
    questions: z.array(leaderboardCellSchema),
  })
  .meta({ id: 'LeaderboardRow' });

/** CON-10: Provisional until every Submit is judged after the end, then Final. */
export const leaderboardSchema = z
  .object({
    state: z.enum(['PROVISIONAL', 'FINAL']),
    pending: z.int(),
    scoring: scoringSchema,
    questions: z.array(z.object({ position: z.int(), title: z.string(), points: z.int() })),
    items: z.array(leaderboardRowSchema),
    /** Your own row, wherever it is; null for guests and people not on it. */
    me: z.union([leaderboardRowSchema, z.null()]),
    total: z.int(),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'Leaderboard' });

export const leaderboardQuerySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,6}$/)
    .optional(),
});

export type Leaderboard = z.infer<typeof leaderboardSchema>;

/** Everyone's standing, for the account that runs the contest (CON-11). */
export const eventResultsSchema = leaderboardSchema
  .omit({ me: true, nextCursor: true })
  .meta({ id: 'EventResults' });

export const rankingRowSchema = z
  .object({
    rank: z.int(),
    username: z.string(),
    rating: z.int(),
    stars: z.int().min(1).max(7),
    contests: z.int(),
  })
  .meta({ id: 'RankingRow' });

export const rankingsSchema = z
  .object({
    items: z.array(rankingRowSchema),
    total: z.int(),
    page: z.int(),
    pageSize: z.int(),
  })
  .meta({ id: 'Rankings' });

export const rankingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const ratingHistorySchema = z
  .object({
    /** Null until the first weekly contest. */
    rating: z.int().nullable(),
    stars: z.int().nullable(),
    rank: z.int().nullable(),
    history: z.array(
      z.object({
        slug: z.string(),
        title: z.string(),
        endsAt: z.iso.datetime(),
        rank: z.int(),
        before: z.int(),
        after: z.int(),
      }),
    ),
  })
  .meta({ id: 'RatingHistory' });

export const appliedRatingsSchema = z
  .object({ participants: z.int() })
  .meta({ id: 'AppliedRatings' });

export const publishedQuestionsSchema = z
  .object({
    published: z.array(z.string()),
    skipped: z.array(z.object({ title: z.string(), reason: z.string() })),
  })
  .meta({ id: 'PublishedWeeklyQuestions' });
