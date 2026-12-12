import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { events } from './events.js';
import { workspaces } from './workspaces.js';

const time = () => timestamp({ withTimezone: true });

export type OrderLine = { label: string; amountPaise: number };
export type OrderKind = 'PUBLISH' | 'MORE_PLACES';
export type OrderStatus = 'CREATED' | 'PAID' | 'EXPIRED' | 'REFUNDED';

/** One payment for an event: publishing it, or more places later (BILL-2, BILL-3). */
export const orders = pgTable(
  'orders',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    kind: text({ enum: ['PUBLISH', 'MORE_PLACES'] }).notNull(),
    status: text({ enum: ['CREATED', 'PAID', 'EXPIRED', 'REFUNDED'] })
      .notNull()
      .default('CREATED'),
    maxQuestions: smallint().notNull(),
    maxPeople: integer().notNull(),
    lines: jsonb().$type<OrderLine[]>().notNull(),
    amountPaise: integer().notNull(),
    providerOrderId: text().unique(),
    providerPaymentId: text().unique(),
    /** False when the money came in but the event had changed; an admin refunds it. */
    applied: boolean(),
    createdAt: time().notNull().defaultNow(),
    paidAt: time(),
    refundedAt: time(),
  },
  (t) => [
    check('orders_kind_check', sql`${t.kind} IN ('PUBLISH','MORE_PLACES')`),
    check('orders_status_check', sql`${t.status} IN ('CREATED','PAID','EXPIRED','REFUNDED')`),
    check('orders_amount_check', sql`${t.amountPaise} > 0`),
    check(
      'orders_payment_check',
      sql`${t.status} NOT IN ('PAID','REFUNDED') OR ${t.providerPaymentId} IS NOT NULL`,
    ),
    uniqueIndex('orders_open_key')
      .on(t.eventId)
      .where(sql`${t.status} = 'CREATED'`),
    index('orders_workspace_idx').on(t.workspaceId, t.id.desc()),
  ],
);

/** Razorpay webhook event IDs already handled, so a repeat does nothing. */
export const paymentWebhooks = pgTable('payment_webhooks', {
  providerEventId: text().primaryKey(),
  receivedAt: time().notNull().defaultNow(),
});
