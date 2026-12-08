import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses writes whose `Origin` isn't the site (docs/security.md, section 9).
 * Paths in `exemptPrefixes` are called by servers, not browsers, and carry
 * their own credentials, such as judge tokens or signed webhooks.
 */
export function requireSameOrigin(options: {
  appOrigin: string;
  exemptPrefixes?: readonly string[];
}): RequestHandler {
  const exempt = options.exemptPrefixes ?? [];
  return (req, _res, next) => {
    if (safeMethods.has(req.method)) return next();
    if (exempt.some((prefix) => req.path.startsWith(prefix))) return next();
    if (req.get('origin') !== options.appOrigin) throw new AppError('BAD_ORIGIN');
    next();
  };
}
