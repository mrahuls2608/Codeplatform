import { Router } from 'express';
import {
  adminUserPatchSchema,
  adminUserQuerySchema,
  auditLogQuerySchema,
  userIdParamsSchema,
} from '../../contracts/admin.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { validate } from '../../http/validate.js';
import { currentUser, requireUser } from '../auth/index.js';
import { changeUser, findAdminUser, searchAuditLog, searchUsers } from './admin.service.js';
import { requireRole } from './roles.js';

/** A malformed ID is a person who doesn't exist. */
function userId(params: unknown): string {
  const parsed = userIdParamsSchema.safeParse(params);
  if (!parsed.success) throw new AppError('NOT_FOUND', 'No such person.');
  return parsed.data.id;
}

/** docs/api-spec.md, section 13: people and the audit log. */
export function adminRoutes({ db }: { db: Database }): Router {
  const router = Router();
  router.use('/admin', requireUser, requireRole('ADMIN'));

  router.get('/admin/users', async (req, res) => {
    const { query } = validate(req, { query: adminUserQuerySchema });
    res.json(await searchUsers(db, query));
  });

  router.get('/admin/users/:id', async (req, res) => {
    const user = await findAdminUser(db, userId(req.params));
    if (!user) throw new AppError('NOT_FOUND', 'No such person.');
    res.json(user);
  });

  router.patch('/admin/users/:id', async (req, res) => {
    const id = userId(req.params);
    const { body } = validate(req, { body: adminUserPatchSchema });
    res.json(await changeUser(db, currentUser(req).id, id, body));
  });

  router.get('/admin/audit-log', async (req, res) => {
    const { query } = validate(req, { query: auditLogQuerySchema });
    res.json(await searchAuditLog(db, query));
  });

  return router;
}
