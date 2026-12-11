import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('HTTP conventions', () => {
  const { app } = useTestApp();

  describe('errors', () => {
    test('an unknown API path returns NOT_FOUND in the standard shape', async () => {
      const res = await request(app).get('/api/v1/nothing-here').expect(404);
      const body = errorBodySchema.parse(res.body);
      expect(body.error.code).toBe('NOT_FOUND');
      expect(body.error.requestId).toBe(res.headers['x-request-id']);
    });

    test('an unknown path outside the API returns NOT_FOUND too', async () => {
      const res = await request(app).get('/nothing-here').expect(404);
      expect(errorCode(res)).toBe('NOT_FOUND');
    });

    test('a body that is not JSON returns VALIDATION_FAILED', async () => {
      const res = await request(app)
        .post('/api/v1/anything')
        .set('Origin', testOrigin)
        .set('Content-Type', 'application/json')
        .send('{"broken":')
        .expect(400);
      expect(errorCode(res)).toBe('VALIDATION_FAILED');
    });

    test('a body over 100 kB returns TOO_LARGE', async () => {
      const res = await request(app)
        .post('/api/v1/anything')
        .set('Origin', testOrigin)
        .send({ text: 'x'.repeat(110 * 1024) })
        .expect(413);
      expect(errorCode(res)).toBe('TOO_LARGE');
    });
  });

  describe('origin check on writes', () => {
    test('a write without Origin is refused with BAD_ORIGIN', async () => {
      const res = await request(app).post('/api/v1/anything').send({}).expect(403);
      expect(errorCode(res)).toBe('BAD_ORIGIN');
    });

    test('a write from another site is refused with BAD_ORIGIN', async () => {
      const res = await request(app)
        .post('/api/v1/anything')
        .set('Origin', 'https://evil.example')
        .send({})
        .expect(403);
      expect(errorCode(res)).toBe('BAD_ORIGIN');
    });

    test('a write from the site passes the check', async () => {
      await request(app).post('/api/v1/anything').set('Origin', testOrigin).send({}).expect(404);
    });

    test('reads need no Origin', async () => {
      await request(app).get('/api/v1/anything').expect(404);
    });

    test('server-to-server paths are exempt; they bring their own credentials', async () => {
      // A foreign Origin doesn't matter here: the judge token is what's checked.
      const res = await request(app)
        .post('/api/v1/internal/judge/claim')
        .set('Origin', 'https://elsewhere.example')
        .send({})
        .expect(401);
      expect(errorCode(res)).toBe('NOT_SIGNED_IN');
    });
  });

  describe('request IDs', () => {
    test('every response carries a new request ID', async () => {
      const first = await request(app).get('/healthz');
      const second = await request(app).get('/healthz');
      expect(first.headers['x-request-id']).toMatch(/^req_[0-9a-f]{16}$/);
      expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
    });

    test('a plain incoming ID from the proxy is kept', async () => {
      const res = await request(app).get('/healthz').set('X-Request-Id', 'proxy_abc12345');
      expect(res.headers['x-request-id']).toBe('proxy_abc12345');
    });

    test('an unsafe incoming ID is replaced', async () => {
      const res = await request(app).get('/healthz').set('X-Request-Id', 'bad id "} forged');
      expect(res.headers['x-request-id']).toMatch(/^req_/);
    });
  });

  describe('security headers', () => {
    test('responses deny framing and sniffing and hide the framework', async () => {
      const res = await request(app).get('/healthz');
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['strict-transport-security']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('default rate limit', () => {
    test('API responses report the limit and what is left', async () => {
      const res = await request(app).get('/api/v1/anything');
      expect(res.headers['ratelimit-limit']).toBe('300');
      expect(Number(res.headers['ratelimit-remaining'])).toBeLessThan(300);
    });

    test('health checks are not rate limited', async () => {
      const res = await request(app).get('/healthz');
      expect(res.headers['ratelimit-limit']).toBeUndefined();
    });
  });
});
