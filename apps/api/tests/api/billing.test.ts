import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { authoredQuestionSchema } from '../../src/contracts/authoring.js';
import { userSchema } from '../../src/contracts/auth.js';
import {
  checkoutSchema,
  orderListSchema,
  orderSchema,
  priceListSchema,
} from '../../src/contracts/billing.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { managedEventSchema, quoteSchema } from '../../src/contracts/events.js';
import { workspaceSchema } from '../../src/contracts/workspaces.js';
import {
  auditLog,
  events,
  orders,
  paymentWebhooks,
  submissions,
  userEmails,
  users,
  workspaces,
} from '../../src/db/schema/index.js';
import { settleOpenOrders } from '../../src/modules/billing/index.js';
import { fakeRazorpay } from '../support/fake-razorpay.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const hour = 60 * 60 * 1000;

describe('payments (BILL-2 to BILL-5)', () => {
  const razorpay = fakeRazorpay();
  const { app, database } = useTestApp({ ownDatabase: true, payments: razorpay.gateway });
  const { db } = database;
  let ip = 0;

  function call(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    cookie?: string,
  ) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.51.100.${(++ip % 250) + 1}`);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  async function person(email = `p${randomUUID().slice(0, 8)}@example.org`) {
    const res = await call('post', '/auth/register')
      .send({ username: `b${randomUUID().slice(0, 8)}`, email, password })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    return { id, cookie, email };
  }

  async function admin() {
    const a = await person();
    await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, a.id));
    return a;
  }

  async function setPrices(
    cookie: string,
    rates = { base: 49_900, question: 5_000, person: 1_000 },
  ) {
    await call('put', '/admin/prices/CONTEST', cookie)
      .send({
        basePaise: rates.base,
        extraQuestionPaise: rates.question,
        extraPersonPaise: rates.person,
        reason: 'Launch prices',
      })
      .expect(200);
  }

  async function account(freeEventsUsed = 3) {
    const owner = await person(`o@b${randomUUID().slice(0, 8)}.in`);
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type: 'CONTEST', name: 'Club', email: owner.email })
          .expect(201)
      ).body,
    );
    await db.update(workspaces).set({ freeEventsUsed }).where(eq(workspaces.id, ws.id));
    return { owner, wid: ws.id };
  }

  /** A draft that passes every check, with one ready coding question. */
  async function readyDraft(wid: string, owner: { id: string; cookie: string }, extra = {}) {
    const e = managedEventSchema.parse(
      (
        await call('post', `/workspaces/${wid}/events`, owner.cookie)
          .send({
            title: 'Paid Sprint',
            startsAt: new Date(Date.now() + hour).toISOString(),
            endsAt: new Date(Date.now() + 3 * hour).toISOString(),
            ...extra,
          })
          .expect(201)
      ).body,
    );
    const q = authoredQuestionSchema.parse(
      (
        await call('post', '/authoring/questions', owner.cookie)
          .send({ type: 'CODING', title: 'Add', workspaceId: wid })
          .expect(201)
      ).body,
    );
    await call('patch', `/authoring/questions/${q.id}`, owner.cookie)
      .send({
        statement: 'Add a and b.',
        signature: {
          name: 'add',
          params: [
            { name: 'a', type: 'int' },
            { name: 'b', type: 'int' },
          ],
          returns: 'long',
        },
      })
      .expect(200);
    for (const [isSample, args, expected] of [
      [true, [1, 2], '3'],
      [false, [5, 5], '10'],
    ] as const) {
      await call('post', `/authoring/questions/${q.id}/tests`, owner.cookie)
        .send({ isSample, args, expected })
        .expect(201);
    }
    const now = authoredQuestionSchema.parse(
      (await call('get', `/authoring/questions/${q.id}`, owner.cookie).expect(200)).body,
    );
    await db.insert(submissions).values({
      userId: owner.id,
      questionId: q.id,
      purpose: 'REFERENCE',
      mode: 'SUBMIT',
      language: 'PYTHON',
      code: 'def add(a, b):\n    return a + b\n',
      idempotencyKey: randomUUID(),
      status: 'DONE',
      verdict: 'ACCEPTED',
      testsTotal: 2,
      testsPassed: 2,
      revision: now.revision,
    });
    await call('put', `/workspaces/${wid}/events/${e.id}/questions`, owner.cookie)
      .send([{ questionId: q.id, points: 100 }])
      .expect(200);
    return e;
  }

  const order = (wid: string, id: string, cookie: string, body: object = { kind: 'PUBLISH' }) =>
    call('post', `/workspaces/${wid}/events/${id}/orders`, cookie).send(body);

  function sendWebhook(event: string, payload: object, secret?: string) {
    const { body, signature } = razorpay.webhook(event, payload, secret);
    return request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', signature)
      .set('X-Razorpay-Event-Id', `evt_${randomUUID().slice(0, 12)}`)
      .send(body);
  }

  const eventRow = async (id: string) =>
    (await db.select().from(events).where(eq(events.id, id)))[0]!;

  test('BILL-4: until prices are set, a paid event can’t be ordered; an admin sets them', async () => {
    const { owner, wid } = await account();
    const e = await readyDraft(wid, owner);
    const off = await order(wid, e.id, owner.cookie);
    expect(off.body).toMatchObject({ error: { code: 'PAID_EVENTS_OFF' } });

    const a = await admin();
    await call('get', '/admin/prices', owner.cookie).expect(403);
    await call('put', '/admin/prices/CONTEST', a.cookie)
      .send({ basePaise: -1, extraQuestionPaise: 0, extraPersonPaise: 0, reason: '' })
      .expect(400);
    await setPrices(a.cookie);
    const list = priceListSchema.parse(
      (await call('get', '/admin/prices', a.cookie).expect(200)).body,
    );
    expect(list.paymentsOn).toBe(true);
    expect(list.prices).toContainEqual({
      workspaceType: 'CONTEST',
      basePaise: 49_900,
      extraQuestionPaise: 5_000,
      extraPersonPaise: 1_000,
    });
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'prices.set'), eq(auditLog.actorId, a.id)));
    expect(entry).toMatchObject({ targetId: 'CONTEST', reason: 'Launch prices' });
  });

  test('BILL-2: pay, then the signed webhook publishes it once; receipts list it (BILL-5)', async () => {
    await setPrices((await admin()).cookie);
    const { owner, wid } = await account();
    const e = await readyDraft(wid, owner);
    const quote = quoteSchema.parse(
      (await call('get', `/workspaces/${wid}/events/${e.id}/quote`, owner.cookie).expect(200)).body,
    );
    expect(quote.totalPaise).toBe(49_900);
    expect(
      errorCode(
        await call('post', `/workspaces/${wid}/events/${e.id}/publish`, owner.cookie).expect(402),
      ),
    ).toBe('PAYMENT_REQUIRED');

    const result = checkoutSchema.parse((await order(wid, e.id, owner.cookie).expect(201)).body);
    expect(result.checkout).toMatchObject({ keyId: 'rzp_test_fake', amountPaise: 49_900 });
    expect(result.order).toMatchObject({ status: 'CREATED', kind: 'PUBLISH' });
    expect((await eventRow(e.id)).status).toBe('DRAFT');

    // A forged webhook changes nothing.
    const providerOrderId = result.checkout!.providerOrderId;
    const payment = razorpay.pay(providerOrderId);
    const entity = {
      id: payment.id,
      order_id: providerOrderId,
      amount: 49_900,
      status: 'captured',
    };
    expect(
      errorCode(
        await sendWebhook('payment.captured', { payment: { entity } }, 'wrong-secret').expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    expect((await eventRow(e.id)).status).toBe('DRAFT');

    await sendWebhook('payment.captured', { payment: { entity } }).expect(200);
    await sendWebhook('order.paid', { payment: { entity } }).expect(200);
    const published = await eventRow(e.id);
    expect(published).toMatchObject({ status: 'PUBLISHED', usedFreeEvent: false });
    expect(published.priceSnapshot).toMatchObject({ extraPersonPaise: 1_000 });

    const receipts = orderListSchema.parse(
      (await call('get', `/workspaces/${wid}/orders`, owner.cookie).expect(200)).body,
    );
    expect(receipts.freeEventsLeft).toBe(0);
    expect(receipts.orders).toHaveLength(1);
    expect(receipts.orders[0]).toMatchObject({
      status: 'PAID',
      applied: true,
      providerPaymentId: payment.id,
      eventTitle: 'Paid Sprint',
      lines: [{ label: 'Base fee', amountPaise: 49_900 }],
    });
    expect(receipts.orders[0]!.receiptNumber).toMatch(/^CP-[0-9A-F]{12}$/);

    // Only the owner pays or reads payments.
    const outsider = await person();
    await call('get', `/workspaces/${wid}/orders`, outsider.cookie).expect(404);
  });

  test('webhooks with the wrong amount, or sent twice, change nothing more', async () => {
    await setPrices((await admin()).cookie);
    const { owner, wid } = await account();
    const e = await readyDraft(wid, owner);
    const result = checkoutSchema.parse((await order(wid, e.id, owner.cookie).expect(201)).body);
    const providerOrderId = result.checkout!.providerOrderId;
    const payment = razorpay.pay(providerOrderId);
    const entity = (amount: number) => ({
      payment: {
        entity: { id: payment.id, order_id: providerOrderId, amount, status: 'captured' },
      },
    });

    // Paid less than the order: acknowledged so Razorpay stops retrying, but nothing applies.
    await sendWebhook('payment.captured', entity(100)).expect(200);
    expect((await eventRow(e.id)).status).toBe('DRAFT');

    // The same event, delivered twice, is handled once.
    const { body, signature } = razorpay.webhook('payment.captured', entity(49_900));
    const deliver = () =>
      request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', signature)
        .set('X-Razorpay-Event-Id', 'evt_same_event')
        .send(body)
        .expect(200);
    await deliver();
    await deliver();
    expect((await eventRow(e.id)).status).toBe('PUBLISHED');
    const receipts = orderListSchema.parse(
      (await call('get', `/workspaces/${wid}/orders`, owner.cookie).expect(200)).body,
    );
    expect(receipts.orders).toHaveLength(1);
    const [row] = await db
      .select()
      .from(paymentWebhooks)
      .where(eq(paymentWebhooks.providerEventId, 'evt_same_event'));
    expect(row).toBeDefined();
  });

  test('a missed webhook: polling asks Razorpay, and a free event covers the base fee', async () => {
    await setPrices((await admin()).cookie);
    const { owner, wid } = await account(0);
    const e = await readyDraft(wid, owner);
    await call('patch', `/workspaces/${wid}/events/${e.id}`, owner.cookie)
      .send({ maxPeople: 40 })
      .expect(200);
    const result = checkoutSchema.parse((await order(wid, e.id, owner.cookie).expect(201)).body);
    expect(result.order!.lines).toEqual([
      { label: 'Free event', amountPaise: 0 },
      { label: '10 extra places', amountPaise: 10_000 },
    ]);
    const id = result.order!.id;

    const before = orderSchema.parse(
      (await call('get', `/workspaces/${wid}/orders/${id}`, owner.cookie).expect(200)).body,
    );
    expect(before.status).toBe('CREATED');
    razorpay.pay(result.checkout!.providerOrderId);
    const after = orderSchema.parse(
      (await call('get', `/workspaces/${wid}/orders/${id}`, owner.cookie).expect(200)).body,
    );
    expect(after).toMatchObject({ status: 'PAID', applied: true });
    expect(await eventRow(e.id)).toMatchObject({
      status: 'PUBLISHED',
      usedFreeEvent: true,
      maxPeople: 40,
    });
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, wid));
    expect(ws!.freeEventsUsed).toBe(1);
  });

  test('changing the draft closes its order; a late payment is kept and flagged for refund', async () => {
    await setPrices((await admin()).cookie);
    const { owner, wid } = await account();
    const e = await readyDraft(wid, owner);
    const first = checkoutSchema.parse((await order(wid, e.id, owner.cookie).expect(201)).body);
    // Ordering again replaces the open order.
    const second = checkoutSchema.parse((await order(wid, e.id, owner.cookie).expect(201)).body);
    const [old] = await db.select().from(orders).where(eq(orders.id, first.order!.id));
    expect(old!.status).toBe('EXPIRED');

    await call('patch', `/workspaces/${wid}/events/${e.id}`, owner.cookie)
      .send({ maxPeople: 50 })
      .expect(200);
    const [closed] = await db.select().from(orders).where(eq(orders.id, second.order!.id));
    expect(closed!.status).toBe('EXPIRED');

    // The person had the checkout open and paid anyway.
    const payment = razorpay.pay(second.checkout!.providerOrderId);
    await sendWebhook('payment.captured', {
      payment: {
        entity: {
          id: payment.id,
          order_id: second.checkout!.providerOrderId,
          amount: payment.amount,
        },
      },
    }).expect(200);
    const [late] = await db.select().from(orders).where(eq(orders.id, second.order!.id));
    expect(late).toMatchObject({ status: 'PAID', applied: false });
    expect((await eventRow(e.id)).status).toBe('DRAFT');
    const flags = await db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.action, 'billing.unapplied-payment'), eq(auditLog.targetId, late!.id)),
      );
    expect(flags).toHaveLength(1);
    expect(
      errorCode(
        await call('delete', `/workspaces/${wid}/events/${e.id}`, owner.cookie).expect(409),
      ),
    ).toBe('EVENT_LOCKED');
  });

  test('BILL-3: more places cost only the difference, at the published price', async () => {
    const a = await admin();
    await setPrices(a.cookie, { base: 49_900, question: 5_000, person: 1_000 });
    const { owner, wid } = await account(0);
    const e = await readyDraft(wid, owner, { maxPeople: 20 });
    await call('post', `/workspaces/${wid}/events/${e.id}/publish`, owner.cookie).expect(200);
    // Prices rise later; this event keeps its own.
    await setPrices(a.cookie, { base: 99_900, question: 9_000, person: 2_000 });

    const free = checkoutSchema.parse(
      (await order(wid, e.id, owner.cookie, { kind: 'MORE_PLACES', maxPeople: 30 }).expect(200))
        .body,
    );
    expect(free).toEqual({ order: null, checkout: null });
    expect((await eventRow(e.id)).maxPeople).toBe(30);

    const bad = await order(wid, e.id, owner.cookie, { kind: 'MORE_PLACES', maxPeople: 30 });
    expect(bad.status).toBe(400);
    expect(errorBodySchema.parse(bad.body).error.fields).toEqual({
      maxPeople: 'Choose more than 30.',
    });

    const paid = checkoutSchema.parse(
      (await order(wid, e.id, owner.cookie, { kind: 'MORE_PLACES', maxPeople: 35 }).expect(201))
        .body,
    );
    expect(paid.order!.lines).toEqual([{ label: '5 extra places', amountPaise: 5_000 }]);
    razorpay.pay(paid.checkout!.providerOrderId);
    await call('get', `/workspaces/${wid}/orders/${paid.order!.id}`, owner.cookie).expect(200);
    expect((await eventRow(e.id)).maxPeople).toBe(35);
  });

  test('8.4: unpaid orders close after an hour; an admin refunds a paid one', async () => {
    const a = await admin();
    await setPrices(a.cookie);
    const { owner, wid } = await account();
    const e1 = await readyDraft(wid, owner);
    const open = checkoutSchema.parse((await order(wid, e1.id, owner.cookie).expect(201)).body);
    expect(
      await settleOpenOrders({ db, gateway: razorpay.gateway }, new Date(Date.now() + 2 * hour)),
    ).toBeGreaterThanOrEqual(1);
    const [expired] = await db.select().from(orders).where(eq(orders.id, open.order!.id));
    expect(expired!.status).toBe('EXPIRED');
    expect(
      errorCode(
        await call('delete', `/workspaces/${wid}/orders/${open.order!.id}`, owner.cookie).expect(
          409,
        ),
      ),
    ).toBe('ALREADY_DECIDED');

    // Razorpay is down: the order isn't left half-made.
    razorpay.setDown(true);
    expect(errorCode(await order(wid, e1.id, owner.cookie).expect(503))).toBe(
      'PAYMENTS_UNAVAILABLE',
    );
    razorpay.setDown(false);

    const e2 = await readyDraft(wid, owner);
    const bought = checkoutSchema.parse((await order(wid, e2.id, owner.cookie).expect(201)).body);
    razorpay.pay(bought.checkout!.providerOrderId);
    await call('get', `/workspaces/${wid}/orders/${bought.order!.id}`, owner.cookie).expect(200);

    await call('post', `/admin/orders/${bought.order!.id}/refund`, owner.cookie)
      .send({ reason: 'x' })
      .expect(403);
    await call('post', `/admin/orders/${bought.order!.id}/refund`, a.cookie).send({}).expect(400);
    const refunded = orderSchema.parse(
      (
        await call('post', `/admin/orders/${bought.order!.id}/refund`, a.cookie)
          .send({ reason: 'Club asked to cancel' })
          .expect(200)
      ).body,
    );
    expect(refunded.status).toBe('REFUNDED');
    expect(razorpay.refunds).toContainEqual({
      paymentId: refunded.providerPaymentId,
      amount: 49_900,
    });
    expect(
      errorCode(
        await call('post', `/admin/orders/${bought.order!.id}/refund`, a.cookie)
          .send({ reason: 'again' })
          .expect(409),
      ),
    ).toBe('ALREADY_DECIDED');
    const all = (await call('get', '/admin/orders?status=REFUNDED', a.cookie).expect(200)).body as {
      orders: { id: string }[];
    };
    expect(all.orders.map((o) => o.id)).toContain(bought.order!.id);
  });
});
