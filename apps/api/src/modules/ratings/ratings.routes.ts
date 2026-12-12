import { Router } from 'express';
import { z } from 'zod';
import { rankingsQuerySchema } from '../../contracts/contests.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { rankings, ratingHistory } from './ratings.service.js';

const usernameParams = z.object({ username: z.string().min(1).max(40) });

/** docs/api-spec.md, section 11: rankings. */
export function ratingRoutes({ db }: { db: Database }): Router {
  const router = Router();

  router.get('/rankings', async (req, res) => {
    const { query } = validate(req, { query: rankingsQuerySchema });
    res.json(await rankings(db, query.page));
  });

  router.get('/users/:username/ratings', async (req, res) => {
    const parsed = usernameParams.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This person doesn't exist.");
    res.json(await ratingHistory(db, parsed.data.username));
  });

  return router;
}
