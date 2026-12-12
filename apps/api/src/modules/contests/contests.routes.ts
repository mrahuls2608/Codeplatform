import { Router } from 'express';
import {
  contestQuerySchema,
  leaderboardQuerySchema,
  contestQuestionParamsSchema,
  contestSlugParamsSchema,
} from '../../contracts/contests.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  contestQuestion,
  contestQuestions,
  getContest,
  leaderboard,
  listContests,
  register,
  withdraw,
} from './contests.service.js';

function slugOf(params: unknown) {
  const parsed = contestSlugParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This contest doesn't exist.");
  return parsed.data.slug;
}

/** docs/api-spec.md, section 7: contests for participants. */
export function contestRoutes({ db }: { db: Database }): Router {
  const router = Router();

  router.get('/contests', async (req, res) => {
    const { query } = validate(req, { query: contestQuerySchema });
    res.json(await listContests(db, query));
  });

  router.get('/contests/:slug', async (req, res) => {
    res.json(await getContest(db, req.user ?? null, slugOf(req.params)));
  });

  router.post('/contests/:slug/registration', requireUser, async (req, res) => {
    res.json(await register(db, currentUser(req), slugOf(req.params)));
  });

  router.delete('/contests/:slug/registration', requireUser, async (req, res) => {
    await withdraw(db, currentUser(req), slugOf(req.params));
    res.status(204).end();
  });

  router.get('/contests/:slug/questions', requireUser, async (req, res) => {
    res.json(await contestQuestions(db, currentUser(req), slugOf(req.params)));
  });

  router.get('/contests/:slug/questions/:position', requireUser, async (req, res) => {
    const parsed = contestQuestionParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This question doesn't exist.");
    res.json(await contestQuestion(db, currentUser(req), parsed.data.slug, parsed.data.position));
  });

  router.get('/contests/:slug/leaderboard', async (req, res) => {
    const { query } = validate(req, { query: leaderboardQuerySchema });
    res.json(
      await leaderboard(db, req.user ?? null, slugOf(req.params), Number(query.cursor ?? 0)),
    );
  });

  return router;
}
