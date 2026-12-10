import { Router, type Request } from 'express';
import {
  emailBodySchema,
  loginBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  verifyEmailBodySchema,
} from '../../contracts/auth.js';
import type { Database } from '../../db/client.js';
import { hitRateLimit, peekRateLimit, rateLimit, tooManyRequests } from '../../http/rate-limit.js';
import { validate } from '../../http/validate.js';
import { AppError } from '../../http/errors.js';
import type { Mailer } from '../../email/mailer.js';
import { login, me, register, toUser } from './auth.service.js';
import { clearSessionCookie, setSessionCookie } from './cookie.js';
import { deleteSession } from './sessions.js';
import { currentUser, requireUser } from './middleware.js';
import {
  addEmail,
  countSend,
  emailOnAccount,
  requestPasswordReset,
  resetPassword,
  sendVerificationLater,
  verifyEmailToken,
} from './email-links.service.js';

/** docs/security.md, section 10. */
const failedLogins = { limit: 5, windowSeconds: 15 * 60 } as const;
const failureKey = (req: Request, email: string) => `login-failed:${email}:${req.ip ?? 'unknown'}`;

export type AuthRouteDeps = { db: Database; mailer: Mailer; appOrigin: string };

export function authRoutes(deps: AuthRouteDeps): Router {
  const { db } = deps;
  const router = Router();

  router.post(
    '/auth/register',
    rateLimit(db, { name: 'register', limit: 5, windowSeconds: 60 * 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: registerBodySchema });
      const { user, token } = await register(db, body);
      setSessionCookie(res, token);
      res.status(201).json(toUser(user));
      // AUTH-4: the first verification email goes out with sign-up.
      sendVerificationLater(deps, req.log, user, body.email);
    },
  );

  router.post(
    '/auth/login',
    rateLimit(db, { name: 'login', limit: 10, windowSeconds: 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: loginBodySchema });
      const key = failureKey(req, body.email);
      const failures = await peekRateLimit(db, key, failedLogins.windowSeconds);
      if (failures.count >= failedLogins.limit) throw tooManyRequests(failures.resetIn);
      try {
        const { user, token } = await login(db, body);
        setSessionCookie(res, token);
        res.json(toUser(user));
      } catch (error) {
        if (error instanceof AppError && error.code === 'WRONG_CREDENTIALS') {
          await hitRateLimit(db, key, failedLogins.windowSeconds);
        }
        throw error;
      }
    },
  );

  router.post('/auth/logout', requireUser, async (req, res) => {
    if (req.sessionTokenHash) await deleteSession(db, req.sessionTokenHash);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/auth/me', requireUser, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await me(db, currentUser(req)));
  });

  // ── Email links (task 2.2) ────────────────────────────────────────────────

  router.post(
    '/auth/emails/verify',
    rateLimit(db, { name: 'verify-email', limit: 30, windowSeconds: 60 * 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: verifyEmailBodySchema });
      res.json(await verifyEmailToken(db, body.token));
    },
  );

  router.post('/auth/emails/resend', requireUser, async (req, res) => {
    const { body } = validate(req, { body: emailBodySchema });
    const user = currentUser(req);
    const row = await emailOnAccount(db, user.id, body.email);
    if (!row) throw new AppError('NOT_FOUND', "This email isn't on your account.");
    // Already verified: nothing to send, and the answer is the same.
    if (!row.verifiedAt) {
      await countSend(db, user.id);
      sendVerificationLater(deps, req.log, user, row.email);
    }
    res.status(202).end();
  });

  router.post('/auth/emails', requireUser, async (req, res) => {
    const { body } = validate(req, { body: emailBodySchema });
    const user = currentUser(req);
    await countSend(db, user.id);
    const added = await addEmail(db, user.id, body.email);
    res.status(201).json(added);
    sendVerificationLater(deps, req.log, user, added.email);
  });

  router.post(
    '/auth/password/forgot',
    rateLimit(db, { name: 'forgot-password', limit: 10, windowSeconds: 60 * 60 }),
    (req, res) => {
      const { body } = validate(req, { body: emailBodySchema });
      // Always 202, before any lookup (AC-AUTH-5.1).
      res.status(202).end();
      requestPasswordReset(deps, req.log, body.email).catch((error: unknown) => {
        req.log.error({ err: error }, 'Password reset request failed');
      });
    },
  );

  router.post(
    '/auth/password/reset',
    rateLimit(db, { name: 'reset-password', limit: 20, windowSeconds: 60 * 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: resetPasswordBodySchema });
      await resetPassword(db, body.token, body.password);
      // Every session ended, this browser's included.
      clearSessionCookie(res);
      res.status(204).end();
    },
  );

  return router;
}
