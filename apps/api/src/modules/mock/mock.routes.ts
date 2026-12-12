import { Router } from 'express';
import {
  activityBodySchema,
  answerBodySchema,
  answerParamsSchema,
  attemptIdParamsSchema,
  mockSettingsSchema,
  notesBodySchema,
} from '../../contracts/mock.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  addActivity,
  checkMock,
  finishAttempt,
  listMocks,
  reportOf,
  saveAnswer,
  saveNotes,
  startMock,
  viewAttempt,
} from './mock.service.js';

const idOf = (params: unknown) => {
  const parsed = attemptIdParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This test doesn't exist.");
  return parsed.data.id;
};

/** docs/api-spec.md, section 6: mock tests and attempts (MOCK-1 to MOCK-5). */
export function mockRoutes({ db }: { db: Database }): Router {
  const router = Router();
  router.use(['/mock-tests', '/attempts'], requireUser);

  router.post('/mock-tests/check', async (req, res) => {
    const { body } = validate(req, { body: mockSettingsSchema });
    res.json(await checkMock(db, currentUser(req), body));
  });

  router.post('/mock-tests', async (req, res) => {
    const { body } = validate(req, { body: mockSettingsSchema });
    res.status(201).json(await startMock(db, currentUser(req), body));
  });

  router.get('/mock-tests', async (req, res) => {
    res.json(await listMocks(db, currentUser(req)));
  });

  router.get('/attempts/:id', async (req, res) => {
    res.json(await viewAttempt(db, currentUser(req), idOf(req.params)));
  });

  router.put('/attempts/:id/answers/:questionId', async (req, res) => {
    const parsed = answerParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This test doesn't exist.");
    const { body } = validate(req, { body: answerBodySchema });
    await saveAnswer(db, currentUser(req), parsed.data.id, parsed.data.questionId, body.chosen);
    res.status(204).end();
  });

  router.post('/attempts/:id/activity', async (req, res) => {
    const { body } = validate(req, { body: activityBodySchema });
    await addActivity(
      db,
      currentUser(req),
      idOf(req.params),
      body.questionId,
      body.seconds,
      body.signals,
    );
    res.status(204).end();
  });

  router.post('/attempts/:id/finish', async (req, res) => {
    const id = idOf(req.params);
    await finishAttempt(db, currentUser(req), id);
    res.json(await viewAttempt(db, currentUser(req), id));
  });

  router.get('/attempts/:id/report', async (req, res) => {
    res.json(await reportOf(db, currentUser(req), idOf(req.params)));
  });

  router.patch('/attempts/:id/notes', async (req, res) => {
    const { body } = validate(req, { body: notesBodySchema });
    await saveNotes(db, currentUser(req), idOf(req.params), body.notes);
    res.status(204).end();
  });

  return router;
}
