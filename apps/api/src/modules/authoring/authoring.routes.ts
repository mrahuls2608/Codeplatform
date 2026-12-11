import express, { Router } from 'express';
import type { z } from 'zod';
import {
  authoringQuerySchema,
  createQuestionBodySchema,
  decisionBodySchema,
  optionsBodySchema,
  questionIdParamsSchema,
  reasonBodySchema,
  testBodySchema,
  testIdParamsSchema,
  updateQuestionBodySchema,
  updateTestBodySchema,
} from '../../contracts/authoring.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/index.js';
import { currentUser, requireUser, requireVerifiedEmail } from '../auth/index.js';
import {
  addTest,
  adminArchive,
  adminPublish,
  createQuestion,
  decide,
  deleteQuestion,
  deleteTest,
  getAuthored,
  importTests,
  listAuthored,
  propose,
  reviewQueue,
  setOptions,
  updateQuestion,
  updateTest,
} from './authoring.service.js';

/** A malformed ID is a question that doesn't exist. */
function ids<S extends z.ZodType>(schema: S, params: unknown): z.infer<S> {
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This question doesn't exist.");
  return parsed.data;
}
const questionId = (params: unknown) => ids(questionIdParamsSchema, params).id;

/** docs/api-spec.md, sections 9 and 13: writing, reviewing and publishing questions. */
export function authoringRoutes({ db }: { db: Database }): Router {
  const router = Router();
  const verified = requireVerifiedEmail(db);

  router.use('/authoring', requireUser);

  router.get('/authoring/questions', async (req, res) => {
    const { query } = validate(req, { query: authoringQuerySchema });
    res.json(await listAuthored(db, currentUser(req), query.status, query.workspaceId));
  });

  router.post('/authoring/questions', verified, async (req, res) => {
    const { body } = validate(req, { body: createQuestionBodySchema });
    res.status(201).json(await createQuestion(db, currentUser(req), body));
  });

  router.get('/authoring/questions/:id', async (req, res) => {
    res.json(await getAuthored(db, currentUser(req), questionId(req.params)));
  });

  router.patch('/authoring/questions/:id', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: updateQuestionBodySchema });
    res.json(await updateQuestion(db, currentUser(req), id, body));
  });

  router.delete('/authoring/questions/:id', async (req, res) => {
    await deleteQuestion(db, currentUser(req), questionId(req.params));
    res.status(204).end();
  });

  router.put('/authoring/questions/:id/options', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: optionsBodySchema });
    res.json(await setOptions(db, currentUser(req), id, body));
  });

  router.post('/authoring/questions/:id/tests', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: testBodySchema });
    res.status(201).json(await addTest(db, currentUser(req), id, body));
  });

  router.post(
    '/authoring/questions/:id/tests/import',
    express.raw({ type: ['application/zip', 'application/octet-stream'], limit: '10mb' }),
    async (req, res) => {
      const id = questionId(req.params);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0)
        throw new AppError('VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { file: 'Send the ZIP file as application/zip.' },
        });
      const dryRun = req.query.dryRun === 'true';
      res.json(await importTests(db, currentUser(req), id, req.body, dryRun));
    },
  );

  router.patch('/authoring/questions/:id/tests/:testId', async (req, res) => {
    const { id, testId } = ids(testIdParamsSchema, req.params);
    const { body } = validate(req, { body: updateTestBodySchema });
    res.json(await updateTest(db, currentUser(req), id, testId, body));
  });

  router.delete('/authoring/questions/:id/tests/:testId', async (req, res) => {
    const { id, testId } = ids(testIdParamsSchema, req.params);
    res.json(await deleteTest(db, currentUser(req), id, testId));
  });

  router.post('/authoring/questions/:id/propose', verified, async (req, res) => {
    res.json(await propose(db, currentUser(req), questionId(req.params)));
  });

  router.use('/review', requireUser, requireRole('REVIEWER'));

  router.get('/review/questions', async (req, res) => {
    res.json(await reviewQueue(db, currentUser(req)));
  });

  router.get('/review/questions/:id', async (req, res) => {
    res.json(await getAuthored(db, currentUser(req), questionId(req.params)));
  });

  router.post('/review/questions/:id/decision', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: decisionBodySchema });
    res.json(await decide(db, currentUser(req), id, body));
  });

  router.use('/admin/questions', requireUser, requireRole('ADMIN'));

  router.post('/admin/questions/:id/publish', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: reasonBodySchema });
    res.json(await adminPublish(db, currentUser(req), id, body.reason));
  });

  router.post('/admin/questions/:id/archive', async (req, res) => {
    const id = questionId(req.params);
    const { body } = validate(req, { body: reasonBodySchema });
    res.json(await adminArchive(db, currentUser(req), id, body.reason));
  });

  return router;
}
