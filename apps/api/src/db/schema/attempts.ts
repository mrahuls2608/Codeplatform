import { sql } from 'drizzle-orm';
import {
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
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { events } from './events.js';
import { questions } from './questions.js';
import { users } from './users.js';

export const attemptKinds = ['MOCK', 'CONTEST', 'HIRING'] as const;

/** What a person chose when starting a mock test (MOCK-1). */
export type MockSettings = {
  minutes: number;
  codingCount: number;
  mcqCount: number;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD' | null;
  topics: string[];
};

const time = () => timestamp({ withTimezone: true });

/**
 * One person's mock test, contest entry or hiring test (docs/data-model.md, section 4).
 */
export const attempts = pgTable(
  'attempts',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    kind: text({ enum: attemptKinds }).notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventId: uuid().references((): AnyPgColumn => events.id),
    settings: jsonb().$type<MockSettings>(),
    consentAt: time(),
    startedAt: time(),
    deadlineAt: time(),
    finishedAt: time(),
    notes: text(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    unique('attempts_event_user_key').on(t.eventId, t.userId),
    check('attempts_kind_check', sql`${t.kind} IN ('MOCK','CONTEST','HIRING')`),
    check('attempts_mock_event_check', sql`(${t.kind} = 'MOCK') = (${t.eventId} IS NULL)`),
    check(
      'attempts_times_check',
      sql`${t.kind} = 'CONTEST' OR (${t.startedAt} IS NOT NULL AND ${t.deadlineAt} IS NOT NULL)`,
    ),
    check('attempts_consent_check', sql`${t.kind} <> 'HIRING' OR ${t.consentAt} IS NOT NULL`),
    index('attempts_user_idx').on(t.userId, t.createdAt.desc()),
    uniqueIndex('attempts_one_mock_key')
      .on(t.userId)
      .where(sql`${t.kind} = 'MOCK' AND ${t.finishedAt} IS NULL`),
  ],
);

/** The questions of a mock test, in order, with their points (PRD 6.3). */
export const attemptQuestions = pgTable(
  'attempt_questions',
  {
    attemptId: uuid()
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    questionId: uuid()
      .notNull()
      .references(() => questions.id),
    position: smallint().notNull(),
    points: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionId] }),
    check('attempt_questions_points_check', sql`${t.points} > 0`),
  ],
);

/** Saved MCQ choices and time spent on each question (MOCK-3). */
export const attemptAnswers = pgTable(
  'attempt_answers',
  {
    attemptId: uuid()
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    questionId: uuid()
      .notNull()
      .references(() => questions.id),
    chosen: smallint()
      .array()
      .notNull()
      .default(sql`'{}'`),
    secondsSpent: integer().notNull().default(0),
    updatedAt: time().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.questionId] })],
);
