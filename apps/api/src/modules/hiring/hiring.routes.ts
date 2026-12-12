import { Router } from 'express';
import {
  candidateParamsSchema,
  hiringTokenParamsSchema,
  inviteEmailsBodySchema,
  inviteParamsSchema,
  startHiringBodySchema,
} from '../../contracts/hiring.js';
import { workspaceEventParamsSchema } from '../../contracts/events.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import {
  candidateReport,
  checkInvites,
  deleteCandidate,
  hiringResults,
  hiringResultsCsv,
  listInvites,
  removeInvite,
  sendInvites,
  startHiring,
  viewInvite,
  type HiringDeps,
} from './hiring.service.js';

function parse<T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: unknown,
  message: string,
) {
  const parsed = schema.safeParse(v);
  if (!parsed.success) throw new AppError('NOT_FOUND', message);
  return parsed.data!;
}

/** docs/api-spec.md, section 8: hiring tests only. */
export function hiringRoutes(deps: HiringDeps): Router {
  const { db } = deps;
  const router = Router();
  const base = '/workspaces/:wid/events/:id';
  const ids = (p: unknown) => parse(workspaceEventParamsSchema, p, "This test doesn't exist.");
  const token = (p: unknown) =>
    parse(hiringTokenParamsSchema, p, 'This link has expired or doesn’t exist.').token;

  router.get(`${base}/invites`, requireUser, async (req, res) => {
    const { wid, id } = ids(req.params);
    res.json(await listInvites(db, currentUser(req), wid, id));
  });

  router.post(`${base}/invites/check`, requireUser, async (req, res) => {
    const { wid, id } = ids(req.params);
    const { body } = validate(req, { body: inviteEmailsBodySchema });
    res.json(await checkInvites(db, currentUser(req), wid, id, body.emails));
  });

  router.post(`${base}/invites`, requireUser, async (req, res) => {
    const { wid, id } = ids(req.params);
    const { body } = validate(req, { body: inviteEmailsBodySchema });
    res.status(201).json(await sendInvites(deps, req.log, currentUser(req), wid, id, body.emails));
  });

  router.delete(`${base}/invites/:inviteId`, requireUser, async (req, res) => {
    const { wid, id, inviteId } = parse(inviteParamsSchema, req.params, 'No such invite.');
    await removeInvite(db, currentUser(req), wid, id, inviteId);
    res.status(204).end();
  });

  router.get(`${base}/candidates`, requireUser, async (req, res) => {
    const { wid, id } = ids(req.params);
    res.json(await hiringResults(db, currentUser(req), wid, id));
  });

  router.get(`${base}/candidates.csv`, requireUser, async (req, res) => {
    const { wid, id } = ids(req.params);
    const csv = await hiringResultsCsv(db, currentUser(req), wid, id);
    res
      .type('text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="candidates.csv"')
      .set('Cache-Control', 'no-store')
      .send(csv);
  });

  router.get(`${base}/candidates/:attemptId`, requireUser, async (req, res) => {
    const { wid, id, attemptId } = parse(candidateParamsSchema, req.params, 'No such candidate.');
    res.json(await candidateReport(db, currentUser(req), wid, id, attemptId));
  });

  router.delete(`${base}/candidates/:attemptId`, requireUser, async (req, res) => {
    const { wid, id, attemptId } = parse(candidateParamsSchema, req.params, 'No such candidate.');
    await deleteCandidate(db, currentUser(req), wid, id, attemptId);
    res.status(204).end();
  });

  router.get('/hiring-invites/:token', requireUser, async (req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json(await viewInvite(db, currentUser(req), token(req.params)));
  });

  router.post('/hiring-invites/:token/start', requireUser, async (req, res) => {
    validate(req, { body: startHiringBodySchema });
    res.status(201).json(await startHiring(db, currentUser(req), token(req.params)));
  });

  return router;
}
