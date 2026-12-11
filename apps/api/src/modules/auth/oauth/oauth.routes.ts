import { Router, type Request, type Response } from 'express';
import * as client from 'openid-client';
import { z } from 'zod';
import { oauthCompleteBodySchema, oauthProviderKeySchema } from '../../../contracts/auth.js';
import type { Database } from '../../../db/client.js';
import { hitRateLimit, rateLimit } from '../../../http/rate-limit.js';
import { validate } from '../../../http/validate.js';
import { toUser } from '../auth.service.js';
import { setSessionCookie } from '../cookie.js';
import {
  completeSignup,
  pendingSignup,
  signInWithProvider,
  signupMinutes,
  type OAuthRefusal,
} from './oauth.service.js';
import { providerKeys, type Checks, type OAuthProviders } from './providers.js';
import { safeReturnTo } from './return-to.js';

/**
 * Cookies for the trip to the provider and back. `__Host-` keeps them to this
 * site; SameSite=Lax still sends them on the provider's redirect back.
 */
const flowCookie = '__Host-oauth';
const signupCookie = '__Host-oauth-signup';
const flowMinutes = 10;
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

const flowSchema = z.object({
  provider: oauthProviderKeySchema,
  state: z.string().min(1),
  codeVerifier: z.string().min(1),
  nonce: z.string().min(1),
  returnTo: z.string(),
});
type Flow = z.infer<typeof flowSchema>;

/** Every way a trip can end without signing in; the sign-in page explains each. */
type Problem = OAuthRefusal | 'cancelled' | 'expired' | 'failed' | 'too-many' | 'off';

/** Starts and callbacks per IP, per 10 minutes. Browsers follow these as pages. */
const tripLimit = { limit: 30, windowSeconds: 10 * 60 } as const;

export type OAuthRouteDeps = {
  db: Database;
  providers: OAuthProviders;
  appOrigin: string;
  /** Public URL of the API, e.g. https://codeplatform.in/api/v1. */
  apiUrl: string;
};

export function oauthRoutes({ db, providers, appOrigin, apiUrl }: OAuthRouteDeps): Router {
  const router = Router();
  const callbackUrl = (key: string) => `${apiUrl}/auth/oauth/${key}/callback`;

  /** Back to the site's sign-in page with a reason it can explain. */
  const toSignIn = (res: Response, problem: Problem, provider?: string) => {
    const query = new URLSearchParams({ error: problem, ...(provider && { provider }) });
    res.redirect(303, `${appOrigin}/signin?${query.toString()}`);
  };

  const overLimit = async (req: Request, name: string) => {
    const { count } = await hitRateLimit(
      db,
      `${name}:ip:${req.ip ?? 'unknown'}`,
      tripLimit.windowSeconds,
    );
    return count > tripLimit.limit;
  };

  router.get('/auth/oauth/providers', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const enabled = providerKeys.flatMap((key) => (providers[key] ? [providers[key]] : []));
    res.json({ providers: enabled.map(({ key, label }) => ({ key, label })) });
  });

  router.get('/auth/oauth/signup', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await pendingSignup(db, cookieOf(req, signupCookie)));
  });

  router.post(
    '/auth/oauth/complete',
    rateLimit(db, { name: 'oauth-complete', limit: 20, windowSeconds: 60 * 60 }),
    async (req, res) => {
      const { body } = validate(req, { body: oauthCompleteBodySchema });
      const done = await completeSignup(db, cookieOf(req, signupCookie), body.username);
      res.clearCookie(signupCookie, cookieOptions);
      setSessionCookie(res, done.token);
      res.status(201).json({ user: toUser(done.user), returnTo: done.returnTo });
    },
  );

  // Step 1: the button links here; we send the browser to the provider.
  router.get('/auth/oauth/:provider', async (req, res) => {
    const key = oauthProviderKeySchema.safeParse(req.params.provider);
    const provider = key.success ? providers[key.data] : undefined;
    if (!key.success || !provider) return toSignIn(res, 'off');
    if (await overLimit(req, 'oauth-start')) return toSignIn(res, 'too-many', key.data);

    const checks: Checks = {
      state: client.randomState(),
      codeVerifier: client.randomPKCECodeVerifier(),
      nonce: client.randomNonce(),
    };
    const flow: Flow = {
      provider: key.data,
      ...checks,
      returnTo: safeReturnTo(req.query.returnTo),
    };
    res.cookie(flowCookie, Buffer.from(JSON.stringify(flow)).toString('base64url'), {
      ...cookieOptions,
      maxAge: flowMinutes * 60 * 1000,
    });
    res.set('Cache-Control', 'no-store');
    res.redirect(303, (await provider.authorizationUrl(callbackUrl(key.data), checks)).href);
  });

  // Step 2: the provider sends the browser back here with a code.
  router.get('/auth/oauth/:provider/callback', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const flow = readFlow(cookieOf(req, flowCookie));
    // Single use: whatever happens next, this trip is over.
    res.clearCookie(flowCookie, cookieOptions);

    const key = oauthProviderKeySchema.safeParse(req.params.provider);
    const provider = key.success ? providers[key.data] : undefined;
    if (!key.success || !provider) return toSignIn(res, 'off');
    if (await overLimit(req, 'oauth-callback')) return toSignIn(res, 'too-many', key.data);
    // Started in another browser, too long ago, or for another provider.
    if (flow?.provider !== key.data) return toSignIn(res, 'expired', key.data);
    if (typeof req.query.error === 'string') {
      return toSignIn(res, req.query.error === 'access_denied' ? 'cancelled' : 'failed', key.data);
    }

    // The path and query the provider sent, on the public address it was sent to.
    const query = req.originalUrl.includes('?')
      ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
      : '';
    let profile;
    try {
      profile = await provider.finish(new URL(`${callbackUrl(key.data)}${query}`), flow);
    } catch (error) {
      // A wrong state, a reused code or a provider outage. Never sign in.
      req.log.warn({ err: error, provider: key.data }, 'OAuth sign-in failed');
      return toSignIn(res, 'failed', key.data);
    }

    const outcome = await signInWithProvider(db, provider, profile, flow.returnTo);
    if (outcome.kind === 'refused') return toSignIn(res, outcome.reason, key.data);
    if (outcome.kind === 'finish') {
      res.cookie(signupCookie, outcome.signupToken, {
        ...cookieOptions,
        maxAge: signupMinutes * 60 * 1000,
      });
      return res.redirect(303, `${appOrigin}/signup/finish`);
    }
    setSessionCookie(res, outcome.token);
    res.redirect(303, `${appOrigin}${flow.returnTo}`);
  });

  return router;
}

function cookieOf(req: Request, name: string): string | undefined {
  const value: unknown = req.cookies?.[name];
  return typeof value === 'string' && value.length <= 2000 ? value : undefined;
}

function readFlow(raw: string | undefined): Flow | undefined {
  if (!raw) return undefined;
  try {
    const parsed = flowSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString()));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
