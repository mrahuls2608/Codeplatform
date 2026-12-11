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
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { workspaces } from './workspaces.js';
import { jsonValue } from './json-value.js';
import { users } from './users.js';

export const questionTypes = ['CODING', 'MCQ'] as const;
export const questionStatuses = [
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'PUBLISHED',
  'ARCHIVED',
  'PRIVATE',
] as const;
export const difficulties = ['EASY', 'MEDIUM', 'HARD'] as const;
export const compareModes = ['EXACT', 'UNORDERED'] as const;

/** A function signature (docs/data-model.md, section 3). The harness checks its shape. */
export type StoredSignature = {
  name: string;
  params: { name: string; type: string }[];
  returns: string;
};

/** Coding questions and MCQs (docs/data-model.md, section 3). */
export const questions = pgTable(
  'questions',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    workspaceId: uuid().references((): AnyPgColumn => workspaces.id),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    type: text({ enum: questionTypes }).notNull(),
    status: text({ enum: questionStatuses }).notNull(),
    slug: text().unique(),
    title: text().notNull(),
    statement: text().notNull().default(''),
    difficulty: text({ enum: difficulties }),
    topics: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    signature: jsonb().$type<StoredSignature>(),
    compare: text({ enum: compareModes }).notNull().default('EXACT'),
    timeLimitMs: integer().notNull().default(2000),
    memoryLimitMb: integer().notNull().default(256),
    hints: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    solution: text(),
    source: text(),
    revision: integer().notNull().default(1),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('questions_type_check', sql`${t.type} IN ('CODING','MCQ')`),
    check(
      'questions_status_check',
      sql`${t.status} IN ('DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','PUBLISHED','ARCHIVED','PRIVATE')`,
    ),
    check('questions_difficulty_check', sql`${t.difficulty} IN ('EASY','MEDIUM','HARD')`),
    check('questions_compare_check', sql`${t.compare} IN ('EXACT','UNORDERED')`),
    check('questions_time_limit_check', sql`${t.timeLimitMs} BETWEEN 500 AND 10000`),
    check('questions_memory_limit_check', sql`${t.memoryLimitMb} BETWEEN 64 AND 512`),
    check(
      'questions_workspace_private_check',
      sql`${t.workspaceId} IS NULL OR ${t.status} = 'PRIVATE'`,
    ),
    check(
      'questions_published_check',
      sql`${t.status} <> 'PUBLISHED' OR (${t.slug} IS NOT NULL AND ${t.difficulty} IS NOT NULL)`,
    ),
    check(
      'questions_coding_signature_check',
      sql`${t.type} <> 'CODING' OR ${t.signature} IS NOT NULL`,
    ),
    index('questions_published_idx')
      .on(t.type, t.difficulty)
      .where(sql`${t.status} = 'PUBLISHED'`),
    index('questions_topics_idx').using('gin', t.topics),
  ],
);

/** A coding question's tests. Samples are shown to people; the rest stay hidden. */
export const tests = pgTable(
  'tests',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    questionId: uuid()
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    isSample: boolean().notNull(),
    args: jsonValue<unknown[]>()().notNull(),
    expected: jsonValue<unknown>()().notNull(),
    explanation: text(),
  },
  // The migration makes this unique key DEFERRABLE, so tests can be reordered in one transaction.
  (t) => [unique('tests_question_position_key').on(t.questionId, t.position)],
);

/** An MCQ's choices. At least two, at most six, and at least one correct. */
export const mcqOptions = pgTable(
  'mcq_options',
  {
    questionId: uuid()
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    body: text().notNull(),
    isCorrect: boolean().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.position] }),
    check('mcq_options_position_check', sql`${t.position} BETWEEN 1 AND 6`),
  ],
);

export const reviewDecisions = ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED'] as const;

/** Each reviewer decision on a proposed question, newest last (REQ-2). */
export const questionReviews = pgTable(
  'question_reviews',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    questionId: uuid()
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    reviewerId: uuid()
      .notNull()
      .references(() => users.id),
    decision: text({ enum: reviewDecisions }).notNull(),
    comment: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'question_reviews_decision_check',
      sql`${t.decision} IN ('APPROVED','REJECTED','CHANGES_REQUESTED')`,
    ),
    index('question_reviews_question_idx').on(t.questionId, t.createdAt),
  ],
);
