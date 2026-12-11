import { Router } from 'express';
import {
  hintParamsSchema,
  questionQuerySchema,
  slugParamsSchema,
} from '../../contracts/questions.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  findHint,
  findQuestion,
  findSolution,
  listQuestions,
  listTopics,
} from './questions.service.js';

const slugOf = (params: unknown) => {
  const parsed = slugParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This question doesn't exist.");
  return parsed.data.slug;
};

/** Global questions (docs/api-spec.md, section 4). */
export function questionRoutes({ db }: { db: Database }): Router {
  const router = Router();

  router.get('/questions', async (req, res) => {
    const { query } = validate(req, { query: questionQuerySchema });
    res.json(await listQuestions(db, req.user?.id ?? null, query));
  });

  router.get('/topics', async (_req, res) => {
    res.json({ topics: await listTopics(db) });
  });

  router.get('/questions/:slug', async (req, res) => {
    res.json(await findQuestion(db, req.user?.id ?? null, slugOf(req.params)));
  });

  router.get('/questions/:slug/hints/:number', requireUser, async (req, res) => {
    const parsed = hintParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This hint doesn't exist.");
    res.json(await findHint(db, currentUser(req).id, parsed.data.slug, parsed.data.number));
  });

  router.get('/questions/:slug/solution', requireUser, async (req, res) => {
    res.json(await findSolution(db, currentUser(req).id, slugOf(req.params)));
  });

  return router;
}
