import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Checkout, Order } from '../../contracts/billing.js';
import { EVENT_LIMITS } from '../../contracts/events.js';
import { FREE_EVENTS } from '../../contracts/workspaces.js';
import { withTransaction, type Database, type Transaction } from '../../db/client.js';
import {
  eventQuestions,
  events,
  orders,
  paymentWebhooks,
  prices,
  workspaces,
  type OrderLine,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import { recordAudit } from '../admin/audit.js';
import type { SessionUser } from '../auth/index.js';
import { closeOpenOrders, loadEvent, quoteFor, toManaged } from '../events/events.service.js';
import { roleIn } from '../workspaces/workspaces.service.js';
import { GatewayError, type PaymentGateway } from './gateway.js';

type Db = Database | Transaction;
type OrderRow = typeof orders.$inferSelect;

export type BillingDeps = { db: Database; gateway: PaymentGateway | undefined; logger?: Logger };

/** An unpaid order older than this is closed (8.4). */
export const ORDER_TTL_MS = 60 * 60 * 1000;

const paymentsOff = () =>
  new AppError(
    'PAID_EVENTS_OFF',
    'This needs payment, and paid events aren’t open yet. Stay within the free limits.',
  );

/** "CP-0193A4F2B1C0": short, unique, and the same on every copy of the receipt. */
export const receiptNumber = (id: string) =>
  `CP-${id.replaceAll('-', '').slice(0, 12).toUpperCase()}`;

async function ownerOf(db: Db, user: SessionUser, workspaceId: string) {
  const found = await roleIn(db, user.id, workspaceId);
  if (!found) throw new AppError('NOT_FOUND', 'No such account.');
  if (found.role !== 'OWNER') throw new AppError('NOT_ALLOWED', 'Only the owner can pay.');
  return found.row;
}

async function toOrders(db: Db, rows: OrderRow[]): Promise<Order[]> {
  if (rows.length === 0) return [];
  const evs = await db
    .select({ id: events.id, title: events.title })
    .from(events)
    .where(
      inArray(
        events.id,
        rows.map((r) => r.eventId),
      ),
    );
  const wss = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(
      inArray(
        workspaces.id,
        rows.map((r) => r.workspaceId),
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    receiptNumber: receiptNumber(r.id),
    kind: r.kind,
    status: r.status,
    eventId: r.eventId,
    eventTitle: evs.find((e) => e.id === r.eventId)?.title ?? '',
    workspaceId: r.workspaceId,
    workspaceName: wss.find((w) => w.id === r.workspaceId)?.name ?? '',
    lines: r.lines,
    amountPaise: r.amountPaise,
    maxQuestions: r.maxQuestions,
    maxPeople: r.maxPeople,
    providerPaymentId: r.providerPaymentId,
    applied: r.applied,
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null,
    refundedAt: r.refundedAt?.toISOString() ?? null,
  }));
}

const one = async (db: Db, row: OrderRow) => (await toOrders(db, [row]))[0]!;

// ── Prices (BILL-4) ────────────────────────────────────────────────────────

export async function listPrices(db: Database, paymentsOn: boolean) {
  const rows = await db.select().from(prices).orderBy(prices.workspaceType);
  return { prices: rows, paymentsOn };
}

export async function setPrice(
  db: Database,
  admin: SessionUser,
  workspaceType: 'CONTEST' | 'COMPANY',
  body: { basePaise: number; extraQuestionPaise: number; extraPersonPaise: number; reason: string },
) {
  const { reason, ...amounts } = body;
  return withTransaction(db, async (tx) => {
    const [row] = await tx
      .insert(prices)
      .values({ workspaceType, ...amounts })
      .onConflictDoUpdate({ target: prices.workspaceType, set: amounts })
      .returning();
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'prices.set',
      targetType: 'prices',
      targetId: workspaceType,
      reason,
      details: amounts,
    });
    return row!;
  });
}

// ── Orders (BILL-2, BILL-3) ────────────────────────────────────────────────

/** POST /workspaces/:wid/events/:id/orders */
export async function createOrder(
  { db, gateway }: BillingDeps,
  user: SessionUser,
  workspaceId: string,
  eventId: string,
  body: { kind: 'PUBLISH' | 'MORE_PLACES'; maxPeople?: number | undefined },
): Promise<Checkout> {
  const draft = await withTransaction(db, async (tx) => {
    const ws = await ownerOf(tx, user, workspaceId);
    if (ws.status !== 'ACTIVE') {
      throw new AppError('NOT_ALLOWED', 'This account can’t publish or pay right now.');
    }
    const event = await loadEvent(tx, workspaceId, eventId, true);
    let lines: OrderLine[];
    let maxQuestions: number;
    let maxPeople: number;

    if (body.kind === 'PUBLISH') {
      if (event.status !== 'DRAFT') {
        throw new AppError('EVENT_LOCKED', 'This event is already published.');
      }
      const managed = await toManaged(tx, event);
      const failed = managed.checklist.filter((c) => !c.ok);
      if (failed.length > 0) {
        throw new AppError(
          'NOT_READY_TO_PUBLISH',
          `Not ready yet: ${failed.map((c) => c.label).join('; ')}.`,
        );
      }
      const [locked] = await tx
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for('update');
      const quote = await quoteFor(tx, locked!, event);
      if (!quote.payable || (quote.totalPaise > 0 && !gateway)) throw paymentsOff();
      if (quote.totalPaise === 0) {
        throw new AppError('NOT_ALLOWED', 'Nothing to pay: publish it for free.');
      }
      lines = quote.lines;
      maxQuestions = Math.max(managed.questions.length, EVENT_LIMITS.freeQuestions);
      maxPeople = event.maxPeople ?? EVENT_LIMITS.freePeople;
    } else {
      if (event.status !== 'PUBLISHED') {
        throw new AppError('EVENT_LOCKED', 'Places can be added once the event is published.');
      }
      if (event.endsAt <= new Date()) throw new AppError('EVENT_ENDED', 'This event has ended.');
      const current = event.maxPeople ?? EVENT_LIMITS.freePeople;
      const wanted = body.maxPeople;
      if (wanted === undefined || wanted <= current) {
        throw new AppError('VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { maxPeople: `Choose more than ${current}.` },
        });
      }
      const extra = (n: number) => Math.max(0, n - EVENT_LIMITS.freePeople);
      const added = extra(wanted) - extra(current);
      if (added === 0) {
        // Still within the places every event includes: nothing to pay.
        await tx.update(events).set({ maxPeople: wanted }).where(eq(events.id, eventId));
        return null;
      }
      // The price that applied when the event was first published (section 6.6).
      const [now] = await tx.select().from(prices).where(eq(prices.workspaceType, ws.type));
      const rate = event.priceSnapshot?.extraPersonPaise ?? now?.extraPersonPaise;
      if (rate === undefined || !gateway) throw paymentsOff();
      if (rate === 0) {
        await tx.update(events).set({ maxPeople: wanted }).where(eq(events.id, eventId));
        return null;
      }
      lines = [
        { label: `${added} extra place${added === 1 ? '' : 's'}`, amountPaise: added * rate },
      ];
      maxQuestions = event.maxQuestions ?? EVENT_LIMITS.freeQuestions;
      maxPeople = wanted;
    }

    await closeOpenOrders(tx, eventId);
    const [row] = await tx
      .insert(orders)
      .values({
        workspaceId,
        eventId,
        kind: body.kind,
        maxQuestions,
        maxPeople,
        lines,
        amountPaise: lines.reduce((sum, l) => sum + l.amountPaise, 0),
      })
      .returning();
    return { row: row!, title: event.title };
  });
  if (draft === null) return { order: null, checkout: null };

  // Outside the transaction: never hold a lock while waiting on the network.
  let providerOrderId: string;
  try {
    providerOrderId = (
      await gateway!.createOrder({
        amountPaise: draft.row.amountPaise,
        receipt: draft.row.id,
        notes: { orderId: draft.row.id, eventId },
      })
    ).id;
  } catch (error) {
    await db.update(orders).set({ status: 'EXPIRED' }).where(eq(orders.id, draft.row.id));
    if (error instanceof GatewayError) {
      throw new AppError(
        'PAYMENTS_UNAVAILABLE',
        'Payments aren’t working right now. Try again soon.',
      );
    }
    throw error;
  }
  const [row] = await db
    .update(orders)
    .set({ providerOrderId })
    .where(eq(orders.id, draft.row.id))
    .returning();
  return {
    order: await one(db, row!),
    checkout: {
      keyId: gateway!.keyId,
      providerOrderId,
      amountPaise: row!.amountPaise,
      currency: 'INR',
      name: 'CodePlatform',
      description:
        body.kind === 'PUBLISH' ? `Publish “${draft.title}”` : `More places for “${draft.title}”`,
    },
  };
}

/**
 * Marks an order paid and applies it, once. A payment that arrives after the
 * event changed is kept as paid but not applied, and flagged for a refund.
 */
export async function fulfil(db: Database, orderId: string, paymentId: string, logger?: Logger) {
  return withTransaction(db, async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
    if (!order || order.status === 'PAID' || order.status === 'REFUNDED') return false;
    const [event] = await tx
      .select()
      .from(events)
      .where(eq(events.id, order.eventId))
      .for('update');
    let applied = false;
    if (
      event &&
      order.kind === 'PUBLISH' &&
      event.status === 'DRAFT' &&
      event.startsAt > new Date()
    ) {
      const count = await tx.$count(eventQuestions, eq(eventQuestions.eventId, event.id));
      const people = event.maxPeople ?? EVENT_LIMITS.freePeople;
      if (count <= order.maxQuestions && people <= order.maxPeople) {
        let usedFree = false;
        if (order.lines.some((l) => l.label === 'Free event')) {
          const taken = await tx
            .update(workspaces)
            .set({ freeEventsUsed: sql`${workspaces.freeEventsUsed} + 1` })
            .where(
              and(eq(workspaces.id, order.workspaceId), lt(workspaces.freeEventsUsed, FREE_EVENTS)),
            )
            .returning({ id: workspaces.id });
          usedFree = taken.length > 0;
        }
        const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, order.workspaceId));
        const [p] = await tx.select().from(prices).where(eq(prices.workspaceType, ws!.type));
        await tx
          .update(events)
          .set({
            status: 'PUBLISHED',
            usedFreeEvent: usedFree,
            maxQuestions: order.maxQuestions,
            priceSnapshot: p
              ? {
                  basePaise: p.basePaise,
                  extraQuestionPaise: p.extraQuestionPaise,
                  extraPersonPaise: p.extraPersonPaise,
                }
              : null,
          })
          .where(eq(events.id, event.id));
        applied = true;
      }
    } else if (
      event &&
      order.kind === 'MORE_PLACES' &&
      event.status === 'PUBLISHED' &&
      event.endsAt > new Date()
    ) {
      await tx
        .update(events)
        .set({ maxPeople: sql`greatest(${events.maxPeople}, ${order.maxPeople})` })
        .where(eq(events.id, event.id));
      applied = true;
    }
    await tx
      .update(orders)
      .set({ status: 'PAID', providerPaymentId: paymentId, paidAt: new Date(), applied })
      .where(eq(orders.id, order.id));
    if (!applied) {
      logger?.warn({ orderId }, 'Payment arrived after the event changed; refund it');
      await recordAudit(tx, {
        actorId: null,
        action: 'billing.unapplied-payment',
        targetType: 'order',
        targetId: order.id,
        reason: 'Paid after the event changed or closed. Refund it.',
      });
    }
    return true;
  });
}

/** Asks Razorpay about one unpaid order, for missed webhooks (8.4). */
async function reconcile({ db, gateway, logger }: BillingDeps, order: OrderRow) {
  if (!gateway || !order.providerOrderId) return;
  const payments = await gateway.orderPayments(order.providerOrderId);
  const captured = payments.find((p) => p.status === 'captured' && p.amount === order.amountPaise);
  if (captured) await fulfil(db, order.id, captured.id, logger);
}

/** GET /workspaces/:wid/orders/:orderId: the checkout page polls this. */
export async function getOrder(
  deps: BillingDeps,
  user: SessionUser,
  workspaceId: string,
  orderId: string,
) {
  await ownerOf(deps.db, user, workspaceId);
  const find = async () => {
    const [row] = await deps.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.workspaceId, workspaceId)));
    if (!row) throw new AppError('NOT_FOUND', 'No such payment.');
    return row;
  };
  let row = await find();
  if (row.status === 'CREATED') {
    try {
      await reconcile(deps, row);
    } catch (error) {
      deps.logger?.warn({ err: error, orderId }, 'Could not check the order with Razorpay');
    }
    row = await find();
  }
  return one(deps.db, row);
}

/** GET /workspaces/:wid/orders (BILL-5) */
export async function listOrders(db: Database, user: SessionUser, workspaceId: string) {
  const ws = await ownerOf(db, user, workspaceId);
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.workspaceId, workspaceId), isNotNull(orders.paidAt)))
    .orderBy(desc(orders.id));
  return { orders: await toOrders(db, rows), freeEventsLeft: FREE_EVENTS - ws.freeEventsUsed };
}

/** DELETE /workspaces/:wid/orders/:orderId: stops an unpaid order. */
export async function cancelOrder(
  db: Database,
  user: SessionUser,
  workspaceId: string,
  orderId: string,
) {
  await ownerOf(db, user, workspaceId);
  const done = await db
    .update(orders)
    .set({ status: 'EXPIRED' })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.workspaceId, workspaceId),
        eq(orders.status, 'CREATED'),
      ),
    )
    .returning({ id: orders.id });
  if (done.length === 0) {
    const [row] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.workspaceId, workspaceId)));
    if (!row) throw new AppError('NOT_FOUND', 'No such payment.');
    throw new AppError('ALREADY_DECIDED', 'Only an unpaid order can be cancelled.');
  }
}

// ── Webhooks ───────────────────────────────────────────────────────────────

type Webhook = {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; amount?: number; status?: string } };
    refund?: { entity?: { payment_id?: string } };
  };
};

/** POST /webhooks/razorpay. Returns whether it was new. */
export async function handleWebhook(
  deps: BillingDeps,
  rawBody: Buffer,
  signature: string,
  eventId: string,
) {
  const { db, gateway, logger } = deps;
  if (!gateway) throw new AppError('NOT_FOUND', 'Payments are off.');
  if (!signature || !gateway.verifyWebhook(rawBody, signature)) {
    throw new AppError('NOT_ALLOWED', 'The signature doesn’t match.');
  }
  const seen = await db
    .select()
    .from(paymentWebhooks)
    .where(eq(paymentWebhooks.providerEventId, eventId));
  if (seen.length > 0) return false;
  let body: Webhook;
  try {
    body = JSON.parse(rawBody.toString('utf8')) as Webhook;
  } catch {
    throw new AppError('VALIDATION_FAILED', 'The body isn’t JSON.');
  }
  const payment = body.payload?.payment?.entity;
  if ((body.event === 'payment.captured' || body.event === 'order.paid') && payment?.order_id) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.providerOrderId, payment.order_id));
    if (!order) logger?.warn({ providerOrderId: payment.order_id }, 'Payment for an unknown order');
    else if (payment.id && payment.amount === order.amountPaise) {
      await fulfil(db, order.id, payment.id, logger);
    } else logger?.warn({ orderId: order.id }, 'Payment amount doesn’t match the order');
  }
  const refunded = body.payload?.refund?.entity?.payment_id;
  if (body.event === 'refund.processed' && refunded) {
    await db
      .update(orders)
      .set({ status: 'REFUNDED', refundedAt: new Date() })
      .where(and(eq(orders.providerPaymentId, refunded), eq(orders.status, 'PAID')));
  }
  // Recorded after the work, so a failure above lets Razorpay's retry try again.
  await db.insert(paymentWebhooks).values({ providerEventId: eventId }).onConflictDoNothing();
  return true;
}

// ── Scheduled work and admins (8.4) ────────────────────────────────────────

/** Checks unpaid orders with Razorpay, then closes those past their time. */
export async function settleOpenOrders(deps: BillingDeps, now = new Date()) {
  const open = await deps.db.select().from(orders).where(eq(orders.status, 'CREATED'));
  for (const order of open) {
    try {
      await reconcile(deps, order);
    } catch (error) {
      deps.logger?.warn({ err: error, orderId: order.id }, 'Could not check the order');
    }
  }
  const closed = await deps.db
    .update(orders)
    .set({ status: 'EXPIRED' })
    .where(
      and(
        eq(orders.status, 'CREATED'),
        or(
          lt(orders.createdAt, new Date(now.getTime() - ORDER_TTL_MS)),
          and(
            isNull(orders.providerOrderId),
            lt(orders.createdAt, new Date(now.getTime() - 10 * 60 * 1000)),
          ),
        ),
      ),
    )
    .returning({ id: orders.id });
  return closed.length;
}

/** GET /admin/orders */
export async function adminOrders(db: Database, status?: OrderRow['status']) {
  const rows = await db
    .select()
    .from(orders)
    .where(status ? eq(orders.status, status) : isNotNull(orders.id))
    .orderBy(desc(orders.id))
    .limit(200);
  return { orders: await toOrders(db, rows) };
}

/** POST /admin/orders/:id/refund: the whole amount, with a reason in the audit log. */
export async function refundOrder(
  { db, gateway }: BillingDeps,
  admin: SessionUser,
  orderId: string,
  reason: string,
) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new AppError('NOT_FOUND', 'No such payment.');
  if (order.status !== 'PAID' || !order.providerPaymentId) {
    throw new AppError('ALREADY_DECIDED', 'Only a paid order can be refunded.');
  }
  if (!gateway) throw paymentsOff();
  try {
    await gateway.refund(order.providerPaymentId, order.amountPaise);
  } catch (error) {
    if (error instanceof GatewayError) {
      throw new AppError('PAYMENTS_UNAVAILABLE', `Razorpay refused the refund. ${error.message}`);
    }
    throw error;
  }
  return withTransaction(db, async (tx) => {
    const [row] = await tx
      .update(orders)
      .set({ status: 'REFUNDED', refundedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'PAID')))
      .returning();
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'billing.refund',
      targetType: 'order',
      targetId: orderId,
      reason,
      details: { amountPaise: order.amountPaise },
    });
    return one(tx, row ?? order);
  });
}
