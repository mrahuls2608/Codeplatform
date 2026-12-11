/**
 * A small stand-in for the API's sign-in endpoints, for browser tests that
 * don't need PostgreSQL. It answers like apps/api/openapi.json says. The
 * full-stack test (tests/fullstack) checks the same pages against the real
 * API. Run with `node tests/support/fake-api.ts`; listens on FAKE_API_PORT.
 *
 * Special emails make hard-to-reach answers easy to test:
 * - limited@example.com → 429 with Retry-After: 754 (sign in, forgot password)
 *
 * Emails aren't sent. `GET /__fake/links?email=` returns the newest verify
 * and reset tokens for an address, so tests can open the links.
 *
 * Google and GitHub: the start link answers at once, as if the person had
 * pressed Allow, using the profile in the browser's `fake-oauth` cookie:
 * {"id":"g-1","email":"a@example.com","verified":true} or {"cancel":true}.
 * FAKE_OAUTH_PROVIDERS picks the buttons (default "google,github").
 *
 * Admin pages: `POST /__fake/role` with {"email","role"} sets a role, as the
 * set-role command does on a real server. The admin endpoints keep the main
 * rules (a reason, the last admin, no banning yourself or an admin).
 */
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

type User = {
  id: string;
  username: string;
  email: string;
  password: string;
  verified: boolean;
  createdAt: string;
  role?: 'USER' | 'REVIEWER' | 'ADMIN';
  bannedAt?: string | null;
  mutedUntil?: string | null;
};
type AuditEntry = {
  id: string;
  actor: { id: string; username: string } | null;
  action: string;
  targetType: string;
  targetId: string;
  targetName: string | null;
  reason: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
};
const audit: AuditEntry[] = [];
type Purpose = 'verify' | 'reset';

const port = Number(process.env.FAKE_API_PORT ?? 3101);
const users = new Map<string, User>();
const sessions = new Map<string, User>();
const cookieName = '__Host-session';
/** token → who and what it's for; deleted when used, like the real API. */
const tokens = new Map<string, { email: string; purpose: Purpose }>();
const newest = new Map<string, Partial<Record<Purpose, string>>>();
const clearCookie = `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;

function newToken(email: string, purpose: Purpose): void {
  // A new link replaces the older one.
  const old = newest.get(email)?.[purpose];
  if (old) tokens.delete(old);
  const token = randomBytes(32).toString('base64url');
  tokens.set(token, { email, purpose });
  newest.set(email, { ...newest.get(email), [purpose]: token });
}

function useToken(token: string, purpose: Purpose): User | undefined {
  const found = tokens.get(token);
  if (!found || found.purpose !== purpose) return undefined;
  tokens.delete(token);
  return users.get(found.email);
}

type Pending = {
  provider: 'GOOGLE' | 'GITHUB';
  providerId: string;
  email: string;
  returnTo: string;
};
const identities = new Map<string, User>();
const signups = new Map<string, Pending>();
const providerKeys = (process.env.FAKE_OAUTH_PROVIDERS ?? 'google,github')
  .split(',')
  .filter((k) => k === 'google' || k === 'github');
const labels = { google: 'Google', github: 'GitHub' } as const;

function cookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(/;\s*/)) {
    const at = part.indexOf('=');
    if (part.slice(0, at) === name) return decodeURIComponent(part.slice(at + 1));
  }
  return undefined;
}

function redirect(
  res: ServerResponse,
  location: string,
  headers: Record<string, string | string[]> = {},
) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...headers });
  res.end();
}

function safeReturnTo(value: string | null): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return ['/signin', '/signup', '/signup/finish'].includes(value.split('?')[0]!) ? '/' : value;
}

/** Plays Google or GitHub: the person pressed Allow (or Cancel). */
function oauthStart(req: IncomingMessage, res: ServerResponse, key: string) {
  if (!(providerKeys as string[]).includes(key)) return redirect(res, '/signin?error=off');
  const query = new URL(req.url ?? '', 'http://fake').searchParams;
  const returnTo = safeReturnTo(query.get('returnTo'));
  const back = (error: string) => redirect(res, `/signin?error=${error}&provider=${key}`);
  type Profile = { id?: string; email?: string; verified?: boolean; cancel?: boolean };
  let profile: Profile;
  try {
    profile = (JSON.parse(cookie(req, 'fake-oauth') ?? 'null') as Profile | null) ?? {};
  } catch {
    profile = {};
  }
  if (profile.cancel) return back('cancelled');
  if (!profile.id) return back('failed');

  const provider = key === 'google' ? 'GOOGLE' : 'GITHUB';
  const connected = identities.get(`${provider}:${profile.id}`);
  if (connected) return redirect(res, returnTo, { 'Set-Cookie': startSession(connected) });

  const email = profile.email?.toLowerCase();
  if (!email || profile.verified === false) return back('no-email');
  const owner = users.get(email);
  if (owner) {
    if (!owner.verified) return back('email-in-use');
    identities.set(`${provider}:${profile.id}`, owner);
    return redirect(res, returnTo, { 'Set-Cookie': startSession(owner) });
  }
  const token = randomBytes(32).toString('base64url');
  signups.set(token, { provider, providerId: profile.id, email, returnTo });
  return redirect(res, '/signup/finish', {
    'Set-Cookie': `__Host-oauth-signup=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800`,
  });
}

const badToken = (res: ServerResponse) =>
  fail(res, 400, 'BAD_TOKEN', 'This link has expired or was already used. Ask for a new one.');

function send(
  res: ServerResponse,
  status: number,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, {
    ...(body !== undefined && { 'Content-Type': 'application/json' }),
    ...headers,
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function fail(res: ServerResponse, status: number, code: string, message: string, extra = {}) {
  send(res, status, { error: { code, message, requestId: 'fake', ...extra } });
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) raw += String(chunk);
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function sessionUser(req: IncomingMessage): User | undefined {
  const match = /(?:^|;\s*)__Host-session=([^;]+)/.exec(req.headers.cookie ?? '');
  const user = match ? sessions.get(match[1]!) : undefined;
  return user?.bannedAt ? undefined : user;
}

const toAdminUser = (u: User) => ({
  id: u.id,
  username: u.username,
  role: u.role ?? 'USER',
  email: u.email,
  emailVerified: u.verified,
  signIn: ['PASSWORD'],
  bannedAt: u.bannedAt ?? null,
  mutedUntil: u.mutedUntil ?? null,
  createdAt: u.createdAt,
});

/** Admin endpoints; undefined when the route isn't one of them. */
async function adminRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  if (!url.pathname.startsWith('/api/v1/admin/')) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  if (me.role !== 'ADMIN')
    return (fail(res, 403, 'NOT_ALLOWED', "You don't have access to this."), true);
  const q = url.searchParams;

  if (req.method === 'GET' && url.pathname === '/api/v1/admin/users') {
    const text = (q.get('q') ?? '').toLowerCase();
    const list = [...users.values()]
      .filter((u) => !text || u.username.toLowerCase().includes(text) || u.email.includes(text))
      .filter((u) => !q.get('role') || (u.role ?? 'USER') === q.get('role'))
      .filter((u) => q.get('status') !== 'banned' || u.bannedAt)
      .reverse();
    return (send(res, 200, { users: list.map(toAdminUser), nextCursor: null }), true);
  }

  if (req.method === 'GET' && url.pathname === '/api/v1/admin/audit-log') {
    const entries = audit
      .filter((e) => !q.get('targetId') || e.targetId === q.get('targetId'))
      .filter((e) => !q.get('actorId') || e.actor?.id === q.get('actorId'))
      .filter((e) => !q.get('action') || e.action === q.get('action'))
      .toReversed();
    return (send(res, 200, { entries, nextCursor: null }), true);
  }

  const match = /^\/api\/v1\/admin\/users\/([^/]+)$/.exec(url.pathname);
  const target = match ? [...users.values()].find((u) => u.id === match[1]) : undefined;
  if (req.method === 'PATCH' && target) {
    const body = await readBody(req);
    const reason = str(body.reason).trim();
    if (reason.length < 3) {
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { reason: 'Say why, for the audit log.' },
        }),
        true
      );
    }
    const log = (action: string, details: Record<string, unknown> | null = null) =>
      audit.push({
        id: crypto.randomUUID(),
        actor: { id: me.id, username: me.username },
        action,
        targetType: 'user',
        targetId: target.id,
        targetName: target.username,
        reason,
        details,
        createdAt: new Date().toISOString(),
      });
    const role = body.role as User['role'] | undefined;
    if (role && role !== (target.role ?? 'USER')) {
      const admins = [...users.values()].filter((u) => u.role === 'ADMIN' && !u.bannedAt);
      if (target.role === 'ADMIN' && admins.length <= 1) {
        return (
          fail(
            res,
            403,
            'NOT_ALLOWED',
            'This is the only admin. Make someone else an admin first.',
          ),
          true
        );
      }
      log('user.role', { from: target.role ?? 'USER', to: role });
      target.role = role;
    }
    if (typeof body.banned === 'boolean' && body.banned !== Boolean(target.bannedAt)) {
      if (body.banned && target.id === me.id) {
        return (fail(res, 403, 'NOT_ALLOWED', "You can't ban yourself."), true);
      }
      if (body.banned && target.role === 'ADMIN') {
        return (
          fail(res, 403, 'NOT_ALLOWED', 'Remove their admin role before banning them.'),
          true
        );
      }
      target.bannedAt = body.banned ? new Date().toISOString() : null;
      log(body.banned ? 'user.ban' : 'user.unban');
    }
    if ('mutedUntil' in body) {
      const until = body.mutedUntil;
      if (until === null && target.mutedUntil) log('user.unmute');
      if (typeof until === 'string') log('user.mute', { until });
      target.mutedUntil = typeof until === 'string' ? until : null;
    }
    return (send(res, 200, toAdminUser(target)), true);
  }
  return (fail(res, 404, 'NOT_FOUND', 'No such person.'), true);
}

function startSession(user: User): string {
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, user);
  return `${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600`;
}

const toUser = (u: User) => ({
  id: u.id,
  username: u.username,
  role: u.role ?? 'USER',
  timeZone: 'Asia/Kolkata',
  createdAt: u.createdAt,
});

const str = (v: unknown) => (typeof v === 'string' ? v : '');

createServer((req, res) => {
  void (async () => {
    const route = `${req.method} ${req.url?.split('?')[0]}`;
    if (await adminRoute(req, res)) return;
    switch (route) {
      case 'GET /readyz':
        return send(res, 200, { status: 'ok', database: 'ok' });

      case 'POST /api/v1/auth/register': {
        const body = await readBody(req);
        const username = str(body.username).trim();
        const email = str(body.email).trim().toLowerCase();
        const password = str(body.password);
        if (password.toLowerCase() === 'password123') {
          return fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
            fields: { password: 'This password is too common. Choose another.' },
          });
        }
        if (users.has(email)) {
          return fail(res, 409, 'EMAIL_TAKEN', 'This email is already registered.', {
            fields: { email: 'This email is already registered. Sign in instead.' },
          });
        }
        if ([...users.values()].some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          return fail(res, 409, 'USERNAME_TAKEN', 'This username is taken.', {
            fields: { username: 'This username is taken. Try another.' },
          });
        }
        const user = {
          id: crypto.randomUUID(),
          username,
          email,
          password,
          verified: false,
          createdAt: new Date().toISOString(),
        };
        users.set(email, user);
        newToken(email, 'verify');
        return send(res, 201, toUser(user), { 'Set-Cookie': startSession(user) });
      }

      case 'POST /api/v1/auth/login': {
        const body = await readBody(req);
        const email = str(body.email).trim().toLowerCase();
        if (email === 'limited@example.com') {
          res.setHeader('Retry-After', '754');
          return fail(res, 429, 'TOO_MANY_REQUESTS', 'Too many requests. Try again later.');
        }
        const user = users.get(email);
        if (!user || user.password !== str(body.password)) {
          return fail(res, 401, 'WRONG_CREDENTIALS', 'The email or password is wrong.');
        }
        if (user.bannedAt) return fail(res, 403, 'NOT_ALLOWED', 'This account is banned.');
        return send(res, 200, toUser(user), { 'Set-Cookie': startSession(user) });
      }

      case 'POST /api/v1/auth/logout': {
        const match = /(?:^|;\s*)__Host-session=([^;]+)/.exec(req.headers.cookie ?? '');
        if (!match || !sessions.delete(match[1]!)) {
          return fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.');
        }
        return send(res, 204, undefined, { 'Set-Cookie': clearCookie });
      }

      case 'GET /api/v1/auth/me': {
        const user = sessionUser(req);
        if (!user) return fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.');
        return send(
          res,
          200,
          {
            user: toUser(user),
            emails: [{ email: user.email, isPrimary: true, verified: user.verified }],
            workspaces: [],
          },
          { 'Cache-Control': 'no-store' },
        );
      }

      case 'POST /api/v1/auth/emails/verify': {
        const user = useToken(str((await readBody(req)).token), 'verify');
        if (!user) return badToken(res);
        user.verified = true;
        return send(res, 200, { email: user.email, isPrimary: true, verified: true });
      }

      case 'POST /api/v1/auth/emails/resend': {
        const user = sessionUser(req);
        if (!user) return fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.');
        const email = str((await readBody(req)).email)
          .trim()
          .toLowerCase();
        if (email !== user.email) return fail(res, 404, 'NOT_FOUND', 'Not found.');
        if (!user.verified) newToken(email, 'verify');
        return send(res, 202);
      }

      case 'POST /api/v1/auth/password/forgot': {
        const email = str((await readBody(req)).email)
          .trim()
          .toLowerCase();
        if (email === 'limited@example.com') {
          res.setHeader('Retry-After', '754');
          return fail(res, 429, 'TOO_MANY_REQUESTS', 'Too many requests. Try again later.');
        }
        if (users.has(email)) newToken(email, 'reset');
        return send(res, 202);
      }

      case 'POST /api/v1/auth/password/reset': {
        const body = await readBody(req);
        const password = str(body.password);
        if ([...password].length < 10) {
          return fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
            fields: { password: 'Use at least 10 characters.' },
          });
        }
        const user = useToken(str(body.token), 'reset');
        if (!user) return badToken(res);
        user.password = password;
        user.verified = true;
        for (const [token, owner] of sessions) if (owner === user) sessions.delete(token);
        return send(res, 204, undefined, { 'Set-Cookie': clearCookie });
      }

      case 'GET /api/v1/auth/oauth/providers':
        return send(res, 200, {
          providers: providerKeys.map((key) => ({
            key,
            label: labels[key],
          })),
        });

      case 'GET /api/v1/auth/oauth/google':
      case 'GET /api/v1/auth/oauth/github':
        return oauthStart(req, res, route.split('/').pop()!);

      case 'GET /api/v1/auth/oauth/signup': {
        const pending = signups.get(cookie(req, '__Host-oauth-signup') ?? '');
        if (!pending) {
          return fail(
            res,
            400,
            'BAD_TOKEN',
            'This sign-in has expired. Start again with Google or GitHub.',
          );
        }
        const suggested = pending.email
          .split('@')[0]!
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 20);
        return send(res, 200, {
          provider: pending.provider,
          email: pending.email,
          suggestedUsername: /^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(suggested) ? suggested : null,
        });
      }

      case 'POST /api/v1/auth/oauth/complete': {
        const token = cookie(req, '__Host-oauth-signup') ?? '';
        const pending = signups.get(token);
        if (!pending) {
          return fail(
            res,
            400,
            'BAD_TOKEN',
            'This sign-in has expired. Start again with Google or GitHub.',
          );
        }
        const username = str((await readBody(req)).username).trim();
        if (!/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(username)) {
          return fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
            fields: {
              username:
                'Use 3 to 20 letters, digits, hyphens or underscores, starting with a letter.',
            },
          });
        }
        if ([...users.values()].some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          return fail(res, 409, 'USERNAME_TAKEN', 'This username is taken.', {
            fields: { username: 'This username is taken. Try another.' },
          });
        }
        signups.delete(token);
        const user: User = {
          id: crypto.randomUUID(),
          username,
          email: pending.email,
          password: randomBytes(16).toString('hex'),
          verified: true,
          createdAt: new Date().toISOString(),
        };
        users.set(user.email, user);
        identities.set(`${pending.provider}:${pending.providerId}`, user);
        return send(
          res,
          201,
          { user: toUser(user), returnTo: pending.returnTo },
          {
            'Set-Cookie': startSession(user),
          },
        );
      }

      case 'POST /__fake/role': {
        const body = await readBody(req);
        const user = users.get(str(body.email).toLowerCase());
        if (!user) return fail(res, 404, 'NOT_FOUND', 'No such person.');
        user.role = body.role as User['role'];
        return send(res, 204, undefined);
      }

      case 'GET /__fake/links': {
        const email = new URL(req.url ?? '', 'http://fake').searchParams.get('email') ?? '';
        return send(res, 200, newest.get(email.toLowerCase()) ?? {});
      }

      default:
        return fail(res, 404, 'NOT_FOUND', 'Not found.');
    }
  })();
}).listen(port, '127.0.0.1', () => {
  // eslint-disable-next-line no-console -- the test runner shows this when the server starts
  console.log(`Fake API on http://127.0.0.1:${port}`);
});
