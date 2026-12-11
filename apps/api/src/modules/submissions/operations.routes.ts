import { Router } from 'express';
import { questionIdParamsSchema, reasonBodySchema } from '../../contracts/authoring.js';
import { submissionIdOnlySchema, systemPatchSchema } from '../../contracts/system.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/index.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  changeSystem,
  rejudgeQuestion,
  rejudgeSubmission,
  systemStatus,
} from './operations.service.js';

const idOf = (schema: typeof submissionIdOnlySchema, params: unknown, what: string) => {
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', `This ${what} doesn't exist.`);
  return parsed.data.id;
};

/** docs/api-spec.md, section 13: rejudging and the system page (ADMIN-3, ADMIN-4). */
export function operationsRoutes({
  db,
  backupsEnabled = false,
}: {
  db: Database;
  backupsEnabled?: boolean;
}): Router {
  const router = Router();
  router.use(
    ['/admin/questions', '/admin/submissions', '/admin/system'],
    requireUser,
    requireRole('ADMIN'),
  );

  router.post('/admin/questions/:id/rejudge', async (req, res) => {
    const id = idOf(questionIdParamsSchema, req.params, 'question');
    const { body } = validate(req, { body: reasonBodySchema });
    res.json(await rejudgeQuestion(db, currentUser(req), id, body.reason));
  });

  router.post('/admin/submissions/:id/rejudge', async (req, res) => {
    const id = idOf(submissionIdOnlySchema, req.params, 'submission');
    const { body } = validate(req, { body: reasonBodySchema });
    res.json(await rejudgeSubmission(db, currentUser(req), id, body.reason));
  });

  router.get('/admin/system', async (_req, res) => {
    res.json(await systemStatus(db, backupsEnabled));
  });

  router.patch('/admin/system', async (req, res) => {
    const { body } = validate(req, { body: systemPatchSchema });
    res.json(await changeSystem(db, currentUser(req), body, backupsEnabled));
  });

  return router;
}
