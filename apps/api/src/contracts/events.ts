import { z } from 'zod';

export const eventKindSchema = z.enum(['CLUB', 'WEEKLY', 'HIRING']);
export const eventStatusSchema = z.enum(['DRAFT', 'AWAITING_PAYMENT', 'PUBLISHED', 'CANCELLED']);
export const scoringSchema = z.enum(['POINTS', 'PENALTY']);

/** Limits from docs/prd.md, sections 6.5 and 6.6. */
export const EVENT_LIMITS = {
  maxQuestions: 50,
  freeQuestions: 3,
  freePeople: 30,
  contestMinMinutes: 15,
  contestMaxMinutes: 7 * 24 * 60,
  hiringMinMinutes: 10,
  hiringMaxMinutes: 240,
  hiringMaxOpenDays: 30,
} as const;

export const checkSchema = z
  .object({ key: z.string(), label: z.string(), ok: z.boolean() })
  .meta({ id: 'PublishCheck' });

export const eventQuestionSchema = z
  .object({
    questionId: z.uuid(),
    title: z.string(),
    type: z.enum(['CODING', 'MCQ']),
    position: z.int(),
    points: z.int(),
    /** What the question still needs before the event can publish. */
    missing: z.array(z.string()),
    /** A published global question: anyone can practise it, so candidates may have seen it (AC-HIRE-1.1). */
    global: z.boolean(),
  })
  .meta({ id: 'EventQuestion' });

/** An event as the account that runs it sees it (docs/api-spec.md, section 7). */
export const managedEventSchema = z
  .object({
    id: z.uuid(),
    kind: eventKindSchema,
    workspaceId: z.uuid().nullable(),
    slug: z.string(),
    title: z.string(),
    description: z.string(),
    status: eventStatusSchema,
    scoring: scoringSchema.nullable(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    durationMinutes: z.int().nullable(),
    maxPeople: z.int().nullable(),
    usedFreeEvent: z.boolean(),
    registered: z.int(),
    questions: z.array(eventQuestionSchema),
    /** Publishing checks (CON-4); every one must pass. */
    checklist: z.array(checkSchema),
    /** Weekly contests: when the admin applied ratings (RANK-2). */
    ratingsAppliedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ManagedEvent' });

export const managedEventSummarySchema = managedEventSchema
  .omit({ questions: true, checklist: true, description: true })
  .extend({ questionCount: z.int() })
  .meta({ id: 'ManagedEventSummary' });

export const managedEventListSchema = z
  .object({ events: z.array(managedEventSummarySchema) })
  .meta({ id: 'ManagedEventList' });

const title = z
  .string({ error: 'Enter a title.' })
  .trim()
  .min(3, 'Use at least 3 characters.')
  .max(100, 'Use at most 100 characters.');
const description = z.string().max(5000, 'Use at most 5,000 characters.');
const when = z.iso.datetime({ offset: true, error: 'Choose a date and time.' });
const people = z
  .int('Use a whole number.')
  .min(1, 'Allow at least 1 person.')
  .max(100_000, 'Use at most 100,000.');

export const createEventBodySchema = z
  .strictObject({
    title,
    description: description.optional(),
    /** Contests only; defaults to points and time. */
    scoring: scoringSchema.optional(),
    startsAt: when,
    endsAt: when,
    /** Hiring tests only: how long each candidate has. */
    durationMinutes: z.int().min(1).max(1440).optional(),
    maxPeople: people.optional(),
  })
  .meta({ id: 'CreateEvent' });

export const updateEventBodySchema = z
  .strictObject({
    title: title.optional(),
    description: description.optional(),
    scoring: scoringSchema.optional(),
    startsAt: when.optional(),
    endsAt: when.optional(),
    durationMinutes: z.int().min(1).max(1440).optional(),
    maxPeople: people.optional(),
  })
  .meta({ id: 'UpdateEvent' });

export const eventQuestionsBodySchema = z
  .array(
    z.strictObject({
      questionId: z.uuid(),
      points: z.int().min(1, 'Points must be at least 1.').max(10_000).default(100),
    }),
  )
  .max(EVENT_LIMITS.maxQuestions, `Use at most ${EVENT_LIMITS.maxQuestions} questions.`)
  .meta({ id: 'EventQuestions' });

export const quoteSchema = z
  .object({
    /** Uses one of the account's free events. */
    usesFreeEvent: z.boolean(),
    freeEventsLeft: z.int(),
    lines: z.array(z.object({ label: z.string(), amountPaise: z.int() })),
    totalPaise: z.int(),
    /** False when the total is above zero and no prices are set yet (BILL-4). */
    payable: z.boolean(),
  })
  .meta({ id: 'Quote' });

export const workspaceEventParamsSchema = z.object({ wid: z.uuid(), id: z.uuid() });
export const workspaceParamsSchema = z.object({ wid: z.uuid() });

export type ManagedEvent = z.infer<typeof managedEventSchema>;
export type Quote = z.infer<typeof quoteSchema>;

export const extendEventBodySchema = z
  .strictObject({ endsAt: z.iso.datetime({ offset: true, error: 'Choose a date and time.' }) })
  .meta({ id: 'ExtendEvent' });
