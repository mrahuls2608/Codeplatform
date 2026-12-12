import { Router } from 'express';
import {
  createEventBodySchema,
  eventQuestionsBodySchema,
  extendEventBodySchema,
  updateEventBodySchema,
  workspaceEventParamsSchema,
  workspaceParamsSchema,
} from '../../contracts/events.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  eventResults,
  eventResultsCsv,
  extendEvent,
  getEvent,
  getQuote,
  listEvents,
  publishEvent,
  setEventQuestions,
  updateEvent,
} from './events.service.js';

/** A malformed ID is something that doesn't exist. */
function params<T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: unknown,
) {
  const parsed = schema.safeParse(v);
  if (!parsed.success) throw new AppError('NOT_FOUND', "This event doesn't exist.");
  return parsed.data!;
}

/** docs/api-spec.md, section 7: events an account runs. */
export function eventRoutes({ db }: { db: Database }): Router {
  const router = Router();
  const base = '/workspaces/:wid/events';
  const ids = (req: { params: unknown }) => params(workspaceEventParamsSchema, req.params);

  router.get(base, requireUser, async (req, res) => {
    const { wid } = params(workspaceParamsSchema, req.params);
    res.json(await listEvents(db, currentUser(req), wid));
  });

  router.post(base, requireUser, async (req, res) => {
    const { wid } = params(workspaceParamsSchema, req.params);
    const { body } = validate(req, { body: createEventBodySchema });
    res.status(201).json(await createEvent(db, currentUser(req), wid, body));
  });

  router.get(`${base}/:id`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    res.json(await getEvent(db, currentUser(req), wid, id));
  });

  router.patch(`${base}/:id`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    const { body } = validate(req, { body: updateEventBodySchema });
    res.json(await updateEvent(db, currentUser(req), wid, id, body));
  });

  router.delete(`${base}/:id`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    await deleteEvent(db, currentUser(req), wid, id);
    res.status(204).end();
  });

  router.put(`${base}/:id/questions`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    const { body } = validate(req, { body: eventQuestionsBodySchema });
    res.json(await setEventQuestions(db, currentUser(req), wid, id, body));
  });

  router.get(`${base}/:id/quote`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    res.json(await getQuote(db, currentUser(req), wid, id));
  });

  router.post(`${base}/:id/publish`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    res.json(await publishEvent(db, currentUser(req), wid, id));
  });

  router.post(`${base}/:id/extend`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    const { body } = validate(req, { body: extendEventBodySchema });
    res.json(await extendEvent(db, currentUser(req), wid, id, new Date(body.endsAt)));
  });

  router.post(`${base}/:id/cancel`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    res.json(await cancelEvent(db, currentUser(req), wid, id));
  });

  router.get(`${base}/:id/results`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    res.json(await eventResults(db, currentUser(req), wid, id));
  });

  router.get(`${base}/:id/results.csv`, requireUser, async (req, res) => {
    const { wid, id } = ids(req);
    const csv = await eventResultsCsv(db, currentUser(req), wid, id);
    res
      .type('text/csv; charset=utf-8')
      .attachment(`results-${id.slice(0, 8)}.csv`)
      .send(csv);
  });

  return router;
}
