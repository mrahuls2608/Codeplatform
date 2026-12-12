import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { GatewayError, razorpayGateway } from '../../src/modules/billing/gateway.js';

/** The real client against a small stand-in for api.razorpay.com. */
describe('Razorpay client', () => {
  let server: Server;
  let apiUrl = '';
  const seen: { method: string; url: string; auth: string; body: unknown }[] = [];

  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        seen.push({
          method: req.method ?? '',
          url: req.url ?? '',
          auth: req.headers.authorization ?? '',
          body: raw ? (JSON.parse(raw) as unknown) : null,
        });
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/v1/orders') return res.end(JSON.stringify({ id: 'order_abc' }));
        if (req.url === '/v1/orders/order_abc/payments') {
          return res.end(
            JSON.stringify({ items: [{ id: 'pay_1', status: 'captured', amount: 100, extra: 1 }] }),
          );
        }
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { description: 'The amount is invalid' } }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const gateway = () =>
    razorpayGateway({ keyId: 'rzp_test_k', keySecret: 's3cret', webhookSecret: 'wh', apiUrl });

  test('creates orders in rupees with basic auth, and lists payments', async () => {
    expect(
      await gateway().createOrder({ amountPaise: 49_900, receipt: 'r1', notes: { a: 'b' } }),
    ).toEqual({ id: 'order_abc' });
    expect(seen.at(-1)).toEqual({
      method: 'POST',
      url: '/v1/orders',
      auth: `Basic ${Buffer.from('rzp_test_k:s3cret').toString('base64')}`,
      body: { amount: 49_900, currency: 'INR', receipt: 'r1', notes: { a: 'b' } },
    });
    expect(await gateway().orderPayments('order_abc')).toEqual([
      { id: 'pay_1', status: 'captured', amount: 100 },
    ]);
  });

  test('an error names the problem but never the key', async () => {
    const error = await gateway()
      .refund('pay_1', 100)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GatewayError);
    expect((error as Error).message).toContain('The amount is invalid');
    expect((error as Error).message).not.toContain('s3cret');
  });

  test('webhook signatures are HMAC-SHA256 of the exact body', () => {
    const body = Buffer.from('{"event":"payment.captured"}');
    const good = createHmac('sha256', 'wh').update(body).digest('hex');
    expect(gateway().verifyWebhook(body, good)).toBe(true);
    expect(gateway().verifyWebhook(Buffer.from(`${body.toString()} `), good)).toBe(false);
    expect(gateway().verifyWebhook(body, 'short')).toBe(false);
  });
});
