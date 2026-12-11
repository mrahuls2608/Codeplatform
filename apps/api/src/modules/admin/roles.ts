import type { RequestHandler } from 'express';
import { AppError } from '../../http/errors.js';
import { currentUser } from '../auth/index.js';

/**
 * Platform roles (docs/security.md, section 6). Admins can do everything a
 * reviewer can. Checked on every request: a role change takes effect at once.
 * Signed out → 401, signed in without the role → 403.
 */
export function requireRole(role: 'REVIEWER' | 'ADMIN'): RequestHandler {
  return (req, _res, next) => {
    const user = currentUser(req);
    const allowed = role === 'REVIEWER' ? user.role !== 'USER' : user.role === 'ADMIN';
    if (!allowed) throw new AppError('NOT_ALLOWED', "You don't have access to this.");
    next();
  };
}
