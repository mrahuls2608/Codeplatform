import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { events } from './events.js';
import { questions } from './questions.js';
import { users } from './users.js';

const time = () => timestamp({ withTimezone: true });

/** One room per global coding question and one per contest (CHAT-1, CHAT-2). */
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    questionId: uuid().references(() => questions.id),
    eventId: uuid().references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text().notNull(),
    isAnnouncement: boolean().notNull().default(false),
    deletedAt: time(),
    deletedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    check('chat_messages_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
    check('chat_messages_room_check', sql`num_nonnulls(${t.questionId}, ${t.eventId}) = 1`),
    index('chat_question_idx')
      .on(t.questionId, t.id.desc())
      .where(sql`${t.questionId} IS NOT NULL`),
    index('chat_event_idx')
      .on(t.eventId, t.id.desc())
      .where(sql`${t.eventId} IS NOT NULL`),
  ],
);

/** A person's report of a message; an admin resolves it (CHAT-4). */
export const chatReports = pgTable(
  'chat_reports',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    messageId: uuid()
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    reporterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text().notNull(),
    resolvedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: time(),
    createdAt: time().notNull().defaultNow(),
  },
  (t) => [
    unique('chat_reports_message_reporter_key').on(t.messageId, t.reporterId),
    index('chat_reports_open_idx')
      .on(t.createdAt)
      .where(sql`${t.resolvedAt} IS NULL`),
  ],
);
