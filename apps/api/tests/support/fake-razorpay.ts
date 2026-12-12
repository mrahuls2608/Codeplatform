import { createHmac, randomUUID } from 'node:crypto';
import {
  GatewayError,
  signatureMatches,
  type PaymentGateway,
} from '../../src/modules/billing/gateway.js';

const webhookSecret = 'whsec_test_fake';

/**
 * Razorpay in memory: orders, payments a test "makes", refunds, and webhooks
 * signed the way Razorpay signs them.
 */
export function fakeRazorpay() {
  const orders = new Map<
    string,
    { amount: number; receipt: string; payments: { id: string; status: string; amount: number }[] }
  >();
  const refunds: { paymentId: string; amount: number }[] = [];
  let down = false;

  const gateway: PaymentGateway = {
    keyId: 'rzp_test_fake',
    createOrder({ amountPaise, receipt }) {
      if (down) return Promise.reject(new GatewayError('Razorpay POST orders failed (HTTP 503)'));
      const id = `order_${randomUUID().slice(0, 14)}`;
      orders.set(id, { amount: amountPaise, receipt, payments: [] });
      return Promise.resolve({ id });
    },
    orderPayments(id) {
      if (down) return Promise.reject(new GatewayError('Razorpay GET orders failed (HTTP 503)'));
      return Promise.resolve([...(orders.get(id)?.payments ?? [])].reverse());
    },
    refund(paymentId, amount) {
      if (down) {
        return Promise.reject(new GatewayError('Razorpay POST payments failed (HTTP 503)'));
      }
      refunds.push({ paymentId, amount });
      return Promise.resolve({ id: `rfnd_${randomUUID().slice(0, 14)}` });
    },
    verifyWebhook: (raw, signature) => signatureMatches(raw, webhookSecret, signature),
  };

  /** The person pays in the checkout; Razorpay captures it. */
  function pay(providerOrderId: string, amount?: number) {
    const order = orders.get(providerOrderId);
    if (!order) throw new Error(`No fake order ${providerOrderId}`);
    const payment = {
      id: `pay_${randomUUID().slice(0, 14)}`,
      status: 'captured',
      amount: amount ?? order.amount,
    };
    order.payments.push(payment);
    return payment;
  }

  /** A webhook body and its signature. */
  function webhook(event: string, payload: object, secret = webhookSecret) {
    const body = JSON.stringify({ entity: 'event', event, payload });
    return { body, signature: createHmac('sha256', secret).update(body).digest('hex') };
  }

  return {
    gateway,
    orders,
    refunds,
    pay,
    webhook,
    setDown: (value: boolean) => (down = value),
  };
}
