import { Router, type Request } from 'express';
import { loginBodySchema, registerBodySchema } from '../../contracts/auth.js';
import type { Database } from '../../db/client.js';
import { hitRateLimit, peekRateLimit, rateLimit, tooManyRequests } from '../../http/rate-limit.js';
import { validate } from '../../http/validate.js';
import { AppError } from '../../http/errors.js';
import { login, me, register, toUser } from './auth.service.js';
import { clearSessionCookie, setSessionCookie } from './cookie.js';
import { deleteSession } from './sessions.js';
import { currentUser, requireUser } from './middleware.js';

/** docs/security.md, section 10. */
const failedLogins = { limit: 5, windowSeconds: 15 * 60 } as const;
const failureKey = (req: Request, email: string) => `login-failed:${email}:${req.ip ?? 'unknown'}`;

export function authRoutes(db: Database): Router {
  const router = Router();

  router.post(
    '/auth/register',
    rateLimit(db, { name: 'register', limit: 5, windowSeconds: 60 * 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: registerBodySchema });
      const { user, token } = await register(db, body);
      setSessionCookie(res, token);
      res.status(201).json(toUser(user));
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

  return router;
}
