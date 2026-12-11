import { Router } from 'express';
import {
  adminWorkspacePatchSchema,
  adminWorkspaceQuerySchema,
  createWorkspaceBodySchema,
  updateWorkspaceBodySchema,
  workspaceIdParamsSchema,
} from '../../contracts/workspaces.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { requireRole } from '../admin/roles.js';
import { currentUser, requireUser, requireVerifiedEmail } from '../auth/index.js';
import {
  changeWorkspace,
  closeWorkspace,
  createWorkspace,
  findWorkspace,
  listWorkspaces,
  updateWorkspace,
} from './workspaces.service.js';

/** A malformed ID is an account that doesn't exist. */
function workspaceId(params: unknown): string {
  const parsed = workspaceIdParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'No such account.');
  return parsed.data.id;
}

/** docs/api-spec.md, section 5 (accounts) and the admin approvals in section 13. */
export function workspaceRoutes({ db }: { db: Database }): Router {
  const router = Router();

  router.post('/workspaces', requireUser, requireVerifiedEmail(db), async (req, res) => {
    const { body } = validate(req, { body: createWorkspaceBodySchema });
    res.status(201).json(await createWorkspace(db, currentUser(req).id, body));
  });

  router.get('/workspaces/:id', requireUser, async (req, res) => {
    res.json(await findWorkspace(db, currentUser(req).id, workspaceId(req.params)));
  });

  router.patch('/workspaces/:id', requireUser, async (req, res) => {
    const id = workspaceId(req.params);
    const { body } = validate(req, { body: updateWorkspaceBodySchema });
    res.json(await updateWorkspace(db, currentUser(req).id, id, body));
  });

  router.post('/workspaces/:id/close', requireUser, async (req, res) => {
    await closeWorkspace(db, currentUser(req).id, workspaceId(req.params));
    res.status(204).end();
  });

  router.get('/admin/workspaces', requireUser, requireRole('ADMIN'), async (req, res) => {
    const { query } = validate(req, { query: adminWorkspaceQuerySchema });
    res.json({ workspaces: await listWorkspaces(db, query) });
  });

  router.patch('/admin/workspaces/:id', requireUser, requireRole('ADMIN'), async (req, res) => {
    const id = workspaceId(req.params);
    const { body } = validate(req, { body: adminWorkspacePatchSchema });
    res.json(await changeWorkspace(db, currentUser(req).id, id, body));
  });

  return router;
}
