import { Router } from 'express';
import {
  changePasswordBodySchema,
  deleteMeBodySchema,
  emailParamsSchema,
  updateMeBodySchema,
} from '../../contracts/account.js';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { rateLimit } from '../../http/rate-limit.js';
import { validate } from '../../http/validate.js';
import { clearSessionCookie, currentUser, requireUser, toUser } from '../auth/index.js';
import { changePassword, deleteMe, findProfile, removeEmail, updateMe } from './account.service.js';

/** Settings and account deletion (task 2.5, AUTH-6), and public profiles. */
export function accountRoutes({ db }: { db: Database }): Router {
  const router = Router();
  // Password checks are slow on purpose; keep guessing slow too.
  const passwordLimit = rateLimit(db, {
    name: 'account-password',
    limit: 10,
    windowSeconds: 15 * 60,
    keyOf: (req) => `user:${req.user?.id ?? req.ip ?? 'unknown'}`,
  });

  router.patch('/users/me', requireUser, async (req, res) => {
    const { body } = validate(req, { body: updateMeBodySchema });
    res.json(toUser(await updateMe(db, currentUser(req), body)));
  });

  router.delete('/users/me', requireUser, passwordLimit, async (req, res) => {
    const { body } = validate(req, { body: deleteMeBodySchema });
    await deleteMe(db, currentUser(req), { signedInAt: req.sessionSignedInAt }, body);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.post('/auth/password/change', requireUser, passwordLimit, async (req, res) => {
    const { body } = validate(req, { body: changePasswordBodySchema });
    await changePassword(
      db,
      currentUser(req),
      { tokenHash: req.sessionTokenHash, signedInAt: req.sessionSignedInAt },
      body,
    );
    res.status(204).end();
  });

  router.delete('/auth/emails/:email', requireUser, async (req, res) => {
    const parsed = emailParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new AppError('NOT_FOUND', "This email isn't on your account.");
    await removeEmail(db, currentUser(req).id, parsed.data.email);
    res.status(204).end();
  });

  router.get('/users/:username', async (req, res) => {
    const profile = await findProfile(db, String(req.params.username).slice(0, 40));
    if (!profile) throw new AppError('NOT_FOUND', 'No one has this username.');
    res.json(profile);
  });

  return router;
}
