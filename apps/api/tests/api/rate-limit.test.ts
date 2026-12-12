import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { errorHandler } from '../../src/http/errors.js';
import { deleteExpiredRateLimits, rateLimit } from '../../src/http/rate-limit.js';
import { requestId } from '../../src/http/request-id.js';
import { errorCode, silentLogger, useTestDatabase } from '../support/test-app.js';

describe('rate limits in PostgreSQL', () => {
  const database = useTestDatabase();

  /**
   * Windows are aligned to the clock, so requests can straddle a boundary and
   * land in two windows. An hour-long window makes that rare enough for tests
   * that count; the Retry-After test keeps a minute.
   */
  function appWithLimit(
    limit: number,
    keyOf?: (req: express.Request) => string,
    windowSeconds = 3600,
  ) {
    const app = express();
    app.use(pinoHttp({ logger: silentLogger, genReqId: requestId }));
    const name = `test-${randomUUID()}`;
    app.get(
      '/limited',
      rateLimit(database.db, { name, limit, windowSeconds, ...(keyOf && { keyOf }) }),
      (_req, res) => {
        res.json({ ok: true });
      },
    );
    app.use(errorHandler);
    return app;
  }

  test('allows requests up to the limit, then refuses with TOO_MANY_REQUESTS', async () => {
    const app = appWithLimit(3, undefined, 60);
    // Start with time to spare in this minute's window, or the requests can
    // straddle two windows and all be allowed.
    const { rows } = await database.pool.query<{ left: string }>(
      'SELECT 60 - extract(epoch FROM now())::numeric % 60 AS left',
    );
    const left = Number(rows[0]!.left);
    if (left < 5) await new Promise((r) => setTimeout(r, left * 1000 + 200));
    for (let i = 0; i < 3; i++) await request(app).get('/limited').expect(200);

    const refused = await request(app).get('/limited').expect(429);
    expect(errorCode(refused)).toBe('TOO_MANY_REQUESTS');
    const retryAfter = Number(refused.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(refused.headers['ratelimit-remaining']).toBe('0');
  });

  test('counts each key separately', async () => {
    const app = appWithLimit(1, (req) => String(req.get('x-user')));
    await request(app).get('/limited').set('x-user', 'priya').expect(200);
    await request(app).get('/limited').set('x-user', 'ravi').expect(200);
    await request(app).get('/limited').set('x-user', 'priya').expect(429);
  });

  test('concurrent requests are counted exactly', async () => {
    const app = appWithLimit(5);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => request(app).get('/limited')),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(3);
  });

  test('deleteExpiredRateLimits removes only windows older than an hour', async () => {
    const oldKey = `old-${randomUUID()}`;
    const freshKey = `fresh-${randomUUID()}`;
    await database.db.execute(sql`
      INSERT INTO rate_limits (key, window_start, count) VALUES
        (${oldKey}, now() - interval '2 hours', 1),
        (${freshKey}, now(), 1)
    `);

    expect(await deleteExpiredRateLimits(database.db)).toBeGreaterThanOrEqual(1);

    const { rows } = await database.pool.query<{ key: string }>(
      'SELECT key FROM rate_limits WHERE key = ANY($1)',
      [[oldKey, freshKey]],
    );
    expect(rows.map((r) => r.key)).toEqual([freshKey]);
  });
});
