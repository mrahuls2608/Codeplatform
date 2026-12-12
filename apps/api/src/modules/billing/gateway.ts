import { createHmac, timingSafeEqual } from 'node:crypto';

/** What the app needs from a payment provider. Tests pass a fake. */
export type PaymentGateway = {
  /** Public key the checkout page uses. */
  keyId: string;
  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<{ id: string }>;
  /** Payments made against an order, newest first. */
  orderPayments(providerOrderId: string): Promise<{ id: string; status: string; amount: number }[]>;
  refund(paymentId: string, amountPaise: number): Promise<{ id: string }>;
  /** Checks a webhook's `X-Razorpay-Signature` against its raw body. */
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
};

export type RazorpaySettings = Readonly<{
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** https://api.razorpay.com unless a test points elsewhere. */
  apiUrl: string;
}>;

export class GatewayError extends Error {
  override name = 'GatewayError';
}

/** HMAC-SHA256 in hex, compared in constant time. */
export function signatureMatches(body: Buffer | string, secret: string, signature: string) {
  const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('hex'));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Razorpay's REST API (https://razorpay.com/docs/api/), called with fetch:
 * three calls don't need the SDK and its dependencies.
 */
export function razorpayGateway(settings: RazorpaySettings): PaymentGateway {
  const auth = `Basic ${Buffer.from(`${settings.keyId}:${settings.keySecret}`).toString('base64')}`;
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${settings.apiUrl}/v1${path}`, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      // The error description names the problem, never the key.
      let reason = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: { description?: string } };
        if (parsed.error?.description) reason += `: ${parsed.error.description}`;
      } catch {
        // Not JSON: keep the status.
      }
      throw new GatewayError(`Razorpay ${method} ${path.split('/')[1]} failed (${reason})`);
    }
    return JSON.parse(text) as T;
  }
  return {
    keyId: settings.keyId,
    async createOrder({ amountPaise, receipt, notes }) {
      const order = await call<{ id: string }>('POST', '/orders', {
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes,
      });
      return { id: order.id };
    },
    async orderPayments(providerOrderId) {
      const list = await call<{ items: { id: string; status: string; amount: number }[] }>(
        'GET',
        `/orders/${encodeURIComponent(providerOrderId)}/payments`,
      );
      return list.items.map(({ id, status, amount }) => ({ id, status, amount }));
    },
    async refund(paymentId, amountPaise) {
      const refund = await call<{ id: string }>(
        'POST',
        `/payments/${encodeURIComponent(paymentId)}/refund`,
        { amount: amountPaise, speed: 'normal' },
      );
      return { id: refund.id };
    },
    verifyWebhook: (rawBody, signature) =>
      signatureMatches(rawBody, settings.webhookSecret, signature),
  };
}
