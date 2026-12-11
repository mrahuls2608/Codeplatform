import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { attempts } from './attempts.js';
import { questions } from './questions.js';
import { jsonValue } from './json-value.js';
import { users } from './users.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const time = () => timestamp({ withTimezone: true });

export const submissionPurposes = ['PRACTICE', 'MOCK', 'CONTEST', 'HIRING', 'REFERENCE'] as const;
export const submissionModes = ['RUN', 'SUBMIT'] as const;
export const submissionLanguages = [
  'JAVASCRIPT',
  'TYPESCRIPT',
  'PYTHON',
  'JAVA',
  'C',
  'CPP',
] as const;
export const submissionStatuses = ['QUEUED', 'RUNNING', 'DONE'] as const;
export const verdicts = [
  'ACCEPTED',
  'WRONG_ANSWER',
  'TIME_LIMIT',
  'MEMORY_LIMIT',
  'OUTPUT_LIMIT',
  'RUNTIME_ERROR',
  'COMPILE_ERROR',
  'JUDGE_ERROR',
] as const;
export type Verdict = (typeof verdicts)[number];

/** Every Run and Submit (docs/data-model.md, section 4). */
export const submissions = pgTable(
  'submissions',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    questionId: uuid()
      .notNull()
      .references(() => questions.id),
    attemptId: uuid().references(() => attempts.id, { onDelete: 'cascade' }),
    purpose: text({ enum: submissionPurposes }).notNull(),
    mode: text({ enum: submissionModes }).notNull(),
    language: text({ enum: submissionLanguages }).notNull(),
    code: text().notNull(),
    idempotencyKey: uuid().notNull(),
    status: text({ enum: submissionStatuses }).notNull().default('QUEUED'),
    verdict: text({ enum: verdicts }),
    testsPassed: smallint().notNull().default(0),
    testsTotal: smallint().notNull(),
    timeMs: integer(),
    memoryKb: integer(),
    compileOutput: text(),
    judgeNote: text(),
    revision: integer().notNull(),
    receivedAt: time().notNull().defaultNow(),
    judgedAt: time(),
  },
  (t) => [
    unique('submissions_idempotency_key').on(t.userId, t.idempotencyKey),
    check(
      'submissions_purpose_check',
      sql`${t.purpose} IN ('PRACTICE','MOCK','CONTEST','HIRING','REFERENCE')`,
    ),
    check('submissions_mode_check', sql`${t.mode} IN ('RUN','SUBMIT')`),
    check(
      'submissions_language_check',
      sql`${t.language} IN ('JAVASCRIPT','TYPESCRIPT','PYTHON','JAVA','C','CPP')`,
    ),
    check('submissions_code_size_check', sql`octet_length(${t.code}) <= 65536`),
    check('submissions_status_check', sql`${t.status} IN ('QUEUED','RUNNING','DONE')`),
    check(
      'submissions_verdict_check',
      sql`${t.verdict} IN ('ACCEPTED','WRONG_ANSWER','TIME_LIMIT','MEMORY_LIMIT','OUTPUT_LIMIT','RUNTIME_ERROR','COMPILE_ERROR','JUDGE_ERROR')`,
    ),
    check('submissions_done_check', sql`(${t.status} = 'DONE') = (${t.verdict} IS NOT NULL)`),
    check(
      'submissions_attempt_check',
      sql`(${t.purpose} IN ('PRACTICE','REFERENCE')) = (${t.attemptId} IS NULL)`,
    ),
    index('submissions_history_idx').on(t.userId, t.receivedAt.desc()),
    index('submissions_attempt_idx')
      .on(t.attemptId, t.questionId, t.receivedAt)
      .where(sql`${t.mode} = 'SUBMIT'`),
    index('submissions_question_idx').on(t.questionId),
    index('submissions_old_runs_idx')
      .on(t.receivedAt)
      .where(sql`${t.mode} = 'RUN'`),
  ],
);

/**
 * One row per test that ran. The last check means the database refuses hidden test data,
 * even if the code has a bug (JUDGE-4).
 */
export const submissionTests = pgTable(
  'submission_tests',
  {
    submissionId: uuid()
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    isSample: boolean().notNull(),
    verdict: text({ enum: verdicts }).notNull(),
    timeMs: integer(),
    memoryKb: integer(),
    args: jsonValue<unknown[]>()(),
    expected: jsonValue<unknown>()(),
    returned: jsonValue<unknown>()(),
    printed: text(),
    errorText: text(),
  },
  (t) => [
    primaryKey({ columns: [t.submissionId, t.position] }),
    check(
      'submission_tests_hidden_check',
      sql`${t.isSample} OR num_nonnulls(${t.args}, ${t.expected}, ${t.returned}, ${t.printed}, ${t.errorText}) = 0`,
    ),
  ],
);

/** Judge workers. Each has its own token; only its SHA-256 is stored. */
export const judges = pgTable('judges', {
  id: text().primaryKey(),
  tokenHash: bytea().notNull().unique(),
  enabled: boolean().notNull().default(true),
  slots: smallint().notNull().default(1),
  lastSeenAt: time(),
});

/** The queue. A row exists until the submission has a verdict. */
export const judgeJobs = pgTable(
  'judge_jobs',
  {
    submissionId: uuid()
      .primaryKey()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    priority: smallint().notNull(),
    attempts: smallint().notNull().default(0),
    availableAt: time().notNull().defaultNow(),
    judgeId: text().references(() => judges.id),
    leaseToken: uuid(),
    leaseExpiresAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [index('judge_jobs_claim_idx').on(t.priority, t.createdAt)],
);

/** First accepted practice Submit per person and question, for progress and streaks. */
export const solves = pgTable(
  'solves',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionId: uuid()
      .notNull()
      .references(() => questions.id),
    solvedAt: time().notNull(),
    solvedOn: date().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.questionId] }),
    index('solves_days_idx').on(t.userId, t.solvedOn.desc()),
  ],
);
