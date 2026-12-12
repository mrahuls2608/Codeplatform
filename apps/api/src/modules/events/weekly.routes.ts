import { Router } from 'express';
import { z } from 'zod';
import {
  createEventBodySchema,
  eventQuestionsBodySchema,
  extendEventBodySchema,
  updateEventBodySchema,
} from '../../contracts/events.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/roles.js';
import { currentUser, requireUser } from '../auth/index.js';
import { publishWeeklyQuestions } from '../authoring/authoring.service.js';
import { applyRatings } from '../ratings/ratings.service.js';
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  eventResults,
  extendEvent,
  getEvent,
  listEvents,
  publishEvent,
  setEventQuestions,
  updateEvent,
  WEEKLY,
} from './events.service.js';

const idParams = z.object({ id: z.uuid() });
function idOf(params: unknown) {
  const parsed = idParams.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This event doesn't exist.");
  return parsed.data.id;
}

/**
 * docs/api-spec.md, section 13: weekly contests. Admins run them with the
 * same tools as a contest account, with no size limit (RANK-1).
 */
export function weeklyRoutes({ db }: { db: Database }): Router {
  const router = Router();
  const base = '/admin/weekly-contests';
  router.use(base, requireUser, requireRole('ADMIN'));

  router.get(base, async (req, res) => {
    res.json(await listEvents(db, currentUser(req), WEEKLY));
  });
  router.post(base, async (req, res) => {
    const { body } = validate(req, { body: createEventBodySchema });
    res.status(201).json(await createEvent(db, currentUser(req), WEEKLY, body));
  });
  router.get(`${base}/:id`, async (req, res) => {
    res.json(await getEvent(db, currentUser(req), WEEKLY, idOf(req.params)));
  });
  router.patch(`${base}/:id`, async (req, res) => {
    const { body } = validate(req, { body: updateEventBodySchema });
    res.json(await updateEvent(db, currentUser(req), WEEKLY, idOf(req.params), body));
  });
  router.delete(`${base}/:id`, async (req, res) => {
    await deleteEvent(db, currentUser(req), WEEKLY, idOf(req.params));
    res.status(204).end();
  });
  router.put(`${base}/:id/questions`, async (req, res) => {
    const { body } = validate(req, { body: eventQuestionsBodySchema });
    res.json(await setEventQuestions(db, currentUser(req), WEEKLY, idOf(req.params), body));
  });
  router.post(`${base}/:id/publish`, async (req, res) => {
    res.json(await publishEvent(db, currentUser(req), WEEKLY, idOf(req.params)));
  });
  router.post(`${base}/:id/extend`, async (req, res) => {
    const { body } = validate(req, { body: extendEventBodySchema });
    res.json(
      await extendEvent(db, currentUser(req), WEEKLY, idOf(req.params), new Date(body.endsAt)),
    );
  });
  router.post(`${base}/:id/cancel`, async (req, res) => {
    res.json(await cancelEvent(db, currentUser(req), WEEKLY, idOf(req.params)));
  });
  router.post(`${base}/:id/publish-questions`, async (req, res) => {
    res.json(await publishWeeklyQuestions(db, currentUser(req), idOf(req.params)));
  });
  router.get(`${base}/:id/results`, async (req, res) => {
    res.json(await eventResults(db, currentUser(req), WEEKLY, idOf(req.params)));
  });
  router.post(`${base}/:id/apply-ratings`, async (req, res) => {
    res.json(await applyRatings(db, currentUser(req), idOf(req.params)));
  });

  return router;
}
