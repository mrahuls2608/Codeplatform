import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { questions } from './questions.js';
import { users } from './users.js';
import { workspaces } from './workspaces.js';

const time = () => timestamp({ withTimezone: true });

export const eventKinds = ['CLUB', 'WEEKLY', 'HIRING'] as const;
export const eventStatuses = ['DRAFT', 'AWAITING_PAYMENT', 'PUBLISHED', 'CANCELLED'] as const;
export const scoringFormats = ['POINTS', 'PENALTY'] as const;
export type EventKind = (typeof eventKinds)[number];
export type EventStatus = (typeof eventStatuses)[number];
export type ScoringFormat = (typeof scoringFormats)[number];

/** Prices in force when an event was published, so later changes don't touch it (BILL-3). */
export type PriceSnapshot = {
  basePaise: number;
  extraQuestionPaise: number;
  extraPersonPaise: number;
};

/** Club contests, weekly contests and hiring tests (docs/data-model.md, section 4). */
export const events = pgTable(
  'events',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    kind: text({ enum: eventKinds }).notNull(),
    workspaceId: uuid().references(() => workspaces.id),
    slug: text().notNull().unique(),
    title: text().notNull(),
    description: text().notNull().default(''),
    status: text({ enum: eventStatuses }).notNull().default('DRAFT'),
    scoring: text({ enum: scoringFormats }),
    startsAt: time().notNull(),
    endsAt: time().notNull(),
    durationMinutes: smallint(),
    maxPeople: integer(),
    maxQuestions: smallint(),
    usedFreeEvent: boolean().notNull().default(false),
    priceSnapshot: jsonb().$type<PriceSnapshot>(),
    ratingsAppliedAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    check('events_kind_check', sql`${t.kind} IN ('CLUB','WEEKLY','HIRING')`),
    check(
      'events_status_check',
      sql`${t.status} IN ('DRAFT','AWAITING_PAYMENT','PUBLISHED','CANCELLED')`,
    ),
    check('events_scoring_check', sql`${t.scoring} IN ('POINTS','PENALTY')`),
    check('events_max_people_check', sql`${t.maxPeople} > 0`),
    check('events_max_questions_check', sql`${t.maxQuestions} > 0`),
    check('events_times_check', sql`${t.endsAt} > ${t.startsAt}`),
    check('events_weekly_check', sql`(${t.kind} = 'WEEKLY') = (${t.workspaceId} IS NULL)`),
    check(
      'events_hiring_duration_check',
      sql`(${t.kind} = 'HIRING') = (${t.durationMinutes} IS NOT NULL)`,
    ),
    check('events_hiring_scoring_check', sql`(${t.kind} = 'HIRING') = (${t.scoring} IS NULL)`),
    check(
      'events_limits_check',
      sql`${t.kind} = 'WEEKLY' OR (${t.maxPeople} IS NOT NULL AND ${t.maxQuestions} IS NOT NULL)`,
    ),
    check('events_ratings_check', sql`${t.kind} = 'WEEKLY' OR ${t.ratingsAppliedAt} IS NULL`),
    index('events_public_idx')
      .on(t.startsAt.desc())
      .where(sql`${t.status} = 'PUBLISHED' AND ${t.kind} <> 'HIRING'`),
    index('events_workspace_idx').on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const eventQuestions = pgTable(
  'event_questions',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    questionId: uuid()
      .notNull()
      .references(() => questions.id),
    position: smallint().notNull(),
    points: integer().notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.questionId] }),
    unique('event_questions_position_key').on(t.eventId, t.position),
    check('event_questions_points_check', sql`${t.points} > 0`),
  ],
);

/** Event prices per account type, set by an admin (BILL-4). No row: only free events publish. */
export const prices = pgTable(
  'prices',
  {
    workspaceType: text({ enum: ['CONTEST', 'COMPANY'] }).primaryKey(),
    basePaise: integer().notNull(),
    extraQuestionPaise: integer().notNull(),
    extraPersonPaise: integer().notNull(),
  },
  (t) => [
    check('prices_type_check', sql`${t.workspaceType} IN ('CONTEST','COMPANY')`),
    check(
      'prices_amounts_check',
      sql`${t.basePaise} >= 0 AND ${t.extraQuestionPaise} >= 0 AND ${t.extraPersonPaise} >= 0`,
    ),
  ],
);

/** What one weekly contest did to each participant's rating (RANK-2, section 6.4). */
export const ratingChanges = pgTable(
  'rating_changes',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rank: integer().notNull(),
    before: integer().notNull(),
    after: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index('rating_changes_user_idx').on(t.userId),
  ],
);
