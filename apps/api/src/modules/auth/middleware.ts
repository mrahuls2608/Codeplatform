import type { RequestHandler } from 'express';
import type { Database } from '../../db/client.js';
import { AppError } from '../../http/errors.js';
import { sessionCookieName, setSessionCookie } from './cookie.js';
import { hasVerifiedEmail } from './email-links.service.js';
import { findSession, type SessionUser } from './sessions.js';

declare global {
  // Express's types merge into this global namespace and interface.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
    interface Request {
      /** The signed-in person, set by loadSession. */
      user?: SessionUser;
      /** Hash of this request's session token, for signing out. */
      sessionTokenHash?: Buffer;
      /** When this session signed in, for actions that need a recent sign-in. */
      sessionSignedInAt?: Date;
    }
  }
}

/**
 * Reads the session cookie on every API request. A missing, expired or unknown
 * cookie leaves the request signed out; routes that need a person use
 * requireUser. A renewed session gets a fresh cookie lifetime.
 */
export function loadSession(db: Database): RequestHandler {
  return async (req, res, next) => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[sessionCookieName];
    if (typeof token === 'string' && token.length > 0 && token.length <= 100) {
      const found = await findSession(db, token);
      if (found) {
        req.user = found.user;
        req.sessionTokenHash = found.tokenHash;
        req.sessionSignedInAt = found.signedInAt;
        if (found.renewed) setSessionCookie(res, token);
      }
    }
    next();
  };
}

/** 401 NOT_SIGNED_IN unless loadSession found a session. */
export const requireUser: RequestHandler = (req, _res, next) => {
  if (!req.user) throw new AppError('NOT_SIGNED_IN', 'Sign in to continue.');
  next();
};

/** The signed-in person; only call after requireUser. */
export function currentUser(req: { user?: SessionUser }): SessionUser {
  if (!req.user) throw new AppError('NOT_SIGNED_IN', 'Sign in to continue.');
  return req.user;
}

/**
 * 403 EMAIL_NOT_VERIFIED unless the person has a verified address. For chat,
 * question proposals and organization accounts (AUTH-4, AC-AUTH-4.1). Use
 * after requireUser.
 */
export function requireVerifiedEmail(db: Database): RequestHandler {
  return async (req, _res, next) => {
    if (!(await hasVerifiedEmail(db, currentUser(req).id))) {
      throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email to continue.');
    }
    next();
  };
}
