import type { CookieOptions, Response } from 'express';
import { sessionDays } from './sessions.js';

/**
 * `__Host-` makes browsers insist on Secure, Path=/ and no Domain, so the
 * cookie can't be set or read by another subdomain (docs/security.md, section 5).
 * Browsers treat http://localhost as secure, so this works in development too.
 */
export const sessionCookieName = '__Host-session';

const options: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
};

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(sessionCookieName, token, { ...options, maxAge: sessionDays * 24 * 60 * 60 * 1000 });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(sessionCookieName, options);
}
