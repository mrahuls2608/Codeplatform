import { Router, type RequestHandler } from 'express';
import {
  createSubmissionBodySchema,
  idempotencyHeaderSchema,
  submissionIdParamsSchema,
  submissionQuerySchema,
} from '../../contracts/submissions.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { rateLimit } from '../../http/rate-limit.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import { createSubmission, findSubmission, listSubmissions } from './submissions.service.js';

/** Run and Submit (docs/api-spec.md, section 5). */
export function submissionRoutes({ db }: { db: Database }): Router {
  const router = Router();
  const perUser = (req: Parameters<RequestHandler>[0]) =>
    `user:${req.user?.id ?? req.ip ?? 'unknown'}`;
  // 20 runs and 6 submits a minute per person (docs/prd.md, section 6.5).
  const runLimit = rateLimit(db, { name: 'run', limit: 20, windowSeconds: 60, keyOf: perUser });
  const submitLimit = rateLimit(db, {
    name: 'submit',
    limit: 6,
    windowSeconds: 60,
    keyOf: perUser,
  });
  const limitByMode: RequestHandler = (req, res, next) => {
    const mode = (req.body as { mode?: unknown } | undefined)?.mode;
    return (mode === 'SUBMIT' ? submitLimit : runLimit)(req, res, next);
  };

  router.post('/submissions', requireUser, limitByMode, async (req, res) => {
    const key = idempotencyHeaderSchema.safeParse(req.get('idempotency-key'));
    if (!key.success)
      throw new AppError('VALIDATION_FAILED', undefined, {
        fields: { 'Idempotency-Key': key.error.issues[0]!.message },
      });
    const { body } = validate(req, { body: createSubmissionBodySchema });
    const result = await createSubmission(db, currentUser(req), key.data, body);
    res.status(result.created ? 201 : 200).json(result.submission);
  });

  router.get('/submissions', requireUser, async (req, res) => {
    const { query } = validate(req, { query: submissionQuerySchema });
    res.json(await listSubmissions(db, currentUser(req).id, query));
  });

  router.get('/submissions/:id', requireUser, async (req, res) => {
    const parsed = submissionIdParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This submission doesn't exist.");
    res.json(await findSubmission(db, currentUser(req).id, parsed.data.id));
  });

  return router;
}
