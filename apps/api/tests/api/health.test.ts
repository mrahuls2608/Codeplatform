import request from 'supertest';
import { afterAll, describe, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { healthSchema, readinessSchema } from '../../src/contracts/health.js';
import { createDatabase } from '../../src/db/client.js';
import { createMemoryMailer } from '../../src/email/mailer.js';
import { silentLogger, testOrigin, useTestApp } from '../support/test-app.js';

describe('health checks', () => {
  const { app } = useTestApp();

  test('/healthz says the process is running', async () => {
    const res = await request(app).get('/healthz').expect(200);
    expect(healthSchema.parse(res.body)).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('/readyz is ok when the database answers', async () => {
    const res = await request(app).get('/readyz').expect(200);
    expect(readinessSchema.parse(res.body)).toEqual({ status: 'ok', database: 'ok' });
  });

  describe('when the database is down', () => {
    // Nothing listens on port 1, so every connection fails at once.
    const down = createDatabase({ url: 'postgres://nobody:none@127.0.0.1:1/none', max: 1 });
    afterAll(() => down.close());
    const brokenApp = createApp({
      config: { appOrigin: testOrigin, trustProxy: 'loopback' },
      database: down,
      logger: silentLogger,
      mailer: createMemoryMailer(),
      oauthProviders: {},
    });

    test('/readyz returns 503 and names the database', async () => {
      const res = await request(brokenApp).get('/readyz').expect(503);
      expect(res.body).toEqual({ status: 'unavailable', database: 'down' });
    });

    test('/healthz still returns 200', async () => {
      await request(brokenApp).get('/healthz').expect(200);
    });
  });
});
