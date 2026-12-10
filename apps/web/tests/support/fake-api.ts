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
};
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
  return match ? sessions.get(match[1]!) : undefined;
}

function startSession(user: User): string {
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, user);
  return `${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600`;
}

const toUser = (u: User) => ({
  id: u.id,
  username: u.username,
  role: 'USER',
  timeZone: 'Asia/Kolkata',
  createdAt: u.createdAt,
});

const str = (v: unknown) => (typeof v === 'string' ? v : '');

createServer((req, res) => {
  void (async () => {
    const route = `${req.method} ${req.url?.split('?')[0]}`;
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
