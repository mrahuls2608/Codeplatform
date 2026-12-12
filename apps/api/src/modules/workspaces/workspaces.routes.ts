import { Router } from 'express';
import {
  adminStartTransferBodySchema,
  adminWorkspacePatchSchema,
  adminWorkspaceQuerySchema,
  createWorkspaceBodySchema,
  startTransferBodySchema,
  transferDecisionBodySchema,
  transferTokenBodySchema,
  updateWorkspaceBodySchema,
  inviteMemberBodySchema,
  memberInviteParamsSchema,
  memberParamsSchema,
  memberRoleBodySchema,
  workspaceIdParamsSchema,
} from '../../contracts/workspaces.js';
import type { Database } from '../../db/client.js';
import type { Mailer } from '../../email/mailer.js';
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
import {
  acceptTransfer,
  adminStartTransfer,
  cancelTransfer,
  confirmTransfer,
  decideTransfer,
  listTransfers,
  objectToTransfer,
  startTransfer,
} from './transfers.service.js';
import {
  acceptMemberInvite,
  cancelMemberInvite,
  changeMemberRole,
  inviteMember,
  removeMember,
  team,
} from './members.service.js';

/** A malformed ID is an account that doesn't exist. */
function workspaceId(params: unknown): string {
  const parsed = workspaceIdParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'No such account.');
  return parsed.data.id;
}

/** docs/api-spec.md, section 5 (accounts) and the admin approvals in section 13. */
export function workspaceRoutes(deps: { db: Database; mailer: Mailer; appOrigin: string }): Router {
  const { db } = deps;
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

  // Company team (ACC-3).
  const member = (params: unknown) => {
    const parsed = memberParamsSchema.safeParse(params);
    if (!parsed.success) throw new AppError('NOT_FOUND', 'This person is not on the team.');
    return parsed.data;
  };

  router.get('/workspaces/:id/members', requireUser, async (req, res) => {
    res.json(await team(db, currentUser(req).id, workspaceId(req.params)));
  });

  router.post('/workspaces/:id/members', requireUser, async (req, res) => {
    const id = workspaceId(req.params);
    const { body } = validate(req, { body: inviteMemberBodySchema });
    res.status(201).json(await inviteMember(deps, req.log, currentUser(req).id, id, body));
  });

  router.patch('/workspaces/:id/members/:userId', requireUser, async (req, res) => {
    const { id, userId } = member(req.params);
    const { body } = validate(req, { body: memberRoleBodySchema });
    res.json(await changeMemberRole(db, currentUser(req).id, id, userId, body.role));
  });

  router.delete('/workspaces/:id/members/:userId', requireUser, async (req, res) => {
    const { id, userId } = member(req.params);
    await removeMember(db, currentUser(req).id, id, userId);
    res.status(204).end();
  });

  router.delete('/workspaces/:id/member-invites/:inviteId', requireUser, async (req, res) => {
    const parsed = memberInviteParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', 'No such invite.');
    await cancelMemberInvite(db, currentUser(req).id, parsed.data.id, parsed.data.inviteId);
    res.status(204).end();
  });

  router.post('/member-invites/accept', requireUser, requireVerifiedEmail(db), async (req, res) => {
    const { body } = validate(req, { body: transferTokenBodySchema });
    res.json(await acceptMemberInvite(db, currentUser(req).id, body.token));
  });

  // Ownership transfers (ACC-6).
  router.post('/workspaces/:id/transfer', requireUser, async (req, res) => {
    const id = workspaceId(req.params);
    const { body } = validate(req, { body: startTransferBodySchema });
    const owner = { id: currentUser(req).id, signedInAt: req.sessionSignedInAt };
    res.status(201).json(await startTransfer(deps, req.log, owner, id, body));
  });

  router.delete('/workspaces/:id/transfer', requireUser, async (req, res) => {
    await cancelTransfer(db, currentUser(req).id, workspaceId(req.params));
    res.status(204).end();
  });

  router.post('/transfers/confirm', async (req, res) => {
    const { body } = validate(req, { body: transferTokenBodySchema });
    res.json(await confirmTransfer(deps, req.log, body.token));
  });

  router.post('/transfers/object', async (req, res) => {
    const { body } = validate(req, { body: transferTokenBodySchema });
    await objectToTransfer(deps, req.log, body.token);
    res.status(204).end();
  });

  router.post('/transfers/accept', requireUser, requireVerifiedEmail(db), async (req, res) => {
    const { body } = validate(req, { body: transferTokenBodySchema });
    res.json(await acceptTransfer(db, currentUser(req).id, body.token));
  });

  router.get('/admin/transfers', requireUser, requireRole('ADMIN'), async (_req, res) => {
    res.json({ transfers: await listTransfers(db) });
  });

  router.post('/admin/transfers', requireUser, requireRole('ADMIN'), async (req, res) => {
    const { body } = validate(req, { body: adminStartTransferBodySchema });
    res.status(201).json(await adminStartTransfer(deps, req.log, currentUser(req).id, body));
  });

  router.post(
    '/admin/transfers/:id/decision',
    requireUser,
    requireRole('ADMIN'),
    async (req, res) => {
      const id = workspaceId(req.params);
      const { body } = validate(req, { body: transferDecisionBodySchema });
      res.json(await decideTransfer(deps, req.log, currentUser(req).id, id, body));
    },
  );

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
