import { Router } from 'express';
import type pg from 'pg';
import type { Readiness } from '../../contracts/health.js';
import { isDatabaseReachable } from '../../db/client.js';

/**
 * `/healthz`: the process is running. `/readyz`: it can also reach the
 * database (docs/architecture.md, section 12). Not rate limited, never cached.
 */
export function healthRoutes(pool: pg.Pool): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/readyz', async (_req, res) => {
    const databaseUp = await isDatabaseReachable(pool);
    const body: Readiness = databaseUp
      ? { status: 'ok', database: 'ok' }
      : { status: 'unavailable', database: 'down' };
    res.status(databaseUp ? 200 : 503).json(body);
  });

  return router;
}
