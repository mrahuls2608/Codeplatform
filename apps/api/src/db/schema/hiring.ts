import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { attempts } from './attempts.js';
import { events } from './events.js';
import { questions } from './questions.js';

const time = () => timestamp({ withTimezone: true });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/** One private link per candidate email and hiring test (HIRE-2). */
export const invites = pgTable(
  'invites',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    tokenHash: bytea().notNull().unique(),
    attemptId: uuid()
      .unique()
      .references(() => attempts.id, { onDelete: 'set null' }),
    sentAt: time(),
  },
  (t) => [
    unique('invites_event_email_key').on(t.eventId, t.email),
    check('invites_email_check', sql`${t.email} = lower(${t.email})`),
  ],
);

export const signalKinds = ['TAB_HIDDEN', 'PASTE'] as const;
export type SignalKind = (typeof signalKinds)[number];

/** Tab switches and pastes during a hiring test; pasted text is never stored (HIRE-4). */
export const integritySignals = pgTable(
  'integrity_signals',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    attemptId: uuid()
      .notNull()
      .references(() => attempts.id, { onDelete: 'cascade' }),
    questionId: uuid().references(() => questions.id),
    kind: text({ enum: signalKinds }).notNull(),
    /** Characters pasted, for PASTE. */
    size: integer(),
    occurredAt: time().notNull().defaultNow(),
  },
  (t) => [
    check('integrity_signals_kind_check', sql`${t.kind} IN ('TAB_HIDDEN','PASTE')`),
    index('integrity_signals_attempt_idx').on(t.attemptId, t.occurredAt),
  ],
);
