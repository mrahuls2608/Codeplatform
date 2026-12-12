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
 * Settings: `POST /__fake/verify` with {"email"} marks an address
 * verified, in place of opening its link.
 *
 * Admin pages: `POST /__fake/role` with {"email","role"} sets a role, as the
 * set-role command does on a real server. The admin endpoints keep the main
 * rules (a reason, the last admin, no banning yourself or an admin).
 *
 * Questions: two published questions, `add-two-numbers` (with hints and a
 * solution) and `longest-word`. Submissions are judged at once by a pretend
 * judge: code containing WRONG gets Wrong answer, SYNTAX a compile error,
 * anything else Accepted. The first poll says Running, the next one Done.
 *
 * Mock tests: three MCQs next to the two coding questions (the third has two
 * right options). `POST /__fake/expire` with {"id"} moves a test's deadline
 * to two seconds from now, to test what happens when time runs out.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

type User = {
  id: string;
  username: string;
  email: string;
  password: string;
  verified: boolean;
  createdAt: string;
  role?: 'USER' | 'REVIEWER' | 'ADMIN';
  timeZone?: string;
  /** Extra addresses, after the main one. */
  extras?: { email: string; verified: boolean }[];
  /** Made through Google or GitHub, with no password of its own yet. */
  oauthOnly?: boolean;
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

/** Settings endpoints (task 2.5); false when the route isn't one of them. */
async function settingsRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const route = `${req.method} ${url.pathname}`;
  const removeMatch = /^DELETE \/api\/v1\/auth\/emails\/(.+)$/.exec(route);
  const known = [
    'PATCH /api/v1/users/me',
    'DELETE /api/v1/users/me',
    'POST /api/v1/auth/password/change',
    'POST /api/v1/auth/emails',
  ];
  if (!known.includes(route) && !removeMatch) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  const invalid = (fields: Record<string, string>) => (
    fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', { fields }),
    true
  );
  const allEmails = () =>
    new Set([
      ...users.keys(),
      ...[...users.values()].flatMap((u) => (u.extras ?? []).map((e) => e.email)),
    ]);

  if (removeMatch) {
    const email = decodeURIComponent(removeMatch[1]!).toLowerCase();
    if (email === me.email) {
      return (
        fail(res, 403, 'NOT_ALLOWED', 'Make another email your main one before removing this one.'),
        true
      );
    }
    const before = me.extras?.length ?? 0;
    me.extras = (me.extras ?? []).filter((e) => e.email !== email);
    if (me.extras.length === before) {
      return (fail(res, 404, 'NOT_FOUND', "This email isn't on your account."), true);
    }
    return (send(res, 204, undefined), true);
  }

  const body = await readBody(req);
  switch (route) {
    case 'POST /api/v1/auth/emails': {
      const email = str(body.email).trim().toLowerCase();
      if (!email.includes('@'))
        return invalid({ email: 'Enter an email address like name@example.com.' });
      if (allEmails().has(email)) {
        return (
          fail(res, 409, 'EMAIL_TAKEN', 'This email is already registered.', {
            fields: { email: 'This email is already on an account.' },
          }),
          true
        );
      }
      (me.extras ??= []).push({ email, verified: false });
      newToken(email, 'verify');
      return (send(res, 201, { email, isPrimary: false, verified: false }), true);
    }
    case 'PATCH /api/v1/users/me': {
      if (typeof body.username === 'string' && body.username !== me.username) {
        const name = body.username.trim();
        if (!/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(name)) {
          return invalid({
            username:
              'Use 3 to 20 letters, digits, hyphens or underscores, starting with a letter.',
          });
        }
        if (
          [...users.values()].some(
            (u) => u !== me && u.username.toLowerCase() === name.toLowerCase(),
          )
        ) {
          return (
            fail(res, 409, 'USERNAME_TAKEN', 'This username is taken.', {
              fields: { username: 'This username is taken. Try another.' },
            }),
            true
          );
        }
        me.username = name;
      }
      if (typeof body.timeZone === 'string') me.timeZone = body.timeZone;
      if (typeof body.primaryEmail === 'string') {
        const extra = me.extras?.find((e) => e.email === body.primaryEmail);
        if (!extra) return invalid({ primaryEmail: "This email isn't on your account." });
        if (!extra.verified)
          return invalid({ primaryEmail: 'Verify this email before making it your main one.' });
        users.delete(me.email);
        me.extras = [
          ...(me.extras ?? []).filter((e) => e !== extra),
          { email: me.email, verified: me.verified },
        ];
        me.email = extra.email;
        me.verified = true;
        users.set(me.email, me);
      }
      return (send(res, 200, toUser(me)), true);
    }
    case 'POST /api/v1/auth/password/change': {
      if (!me.oauthOnly) {
        if (!str(body.currentPassword))
          return invalid({ currentPassword: 'Enter your current password.' });
        if (str(body.currentPassword) !== me.password)
          return invalid({ currentPassword: 'This password is wrong.' });
      }
      if (str(body.newPassword).length < 10) {
        return invalid({ newPassword: 'Use at least 10 characters.' });
      }
      me.password = str(body.newPassword);
      me.oauthOnly = false;
      for (const [token, user] of sessions) {
        if (user === me && !req.headers.cookie?.includes(token)) sessions.delete(token);
      }
      return (send(res, 204, undefined), true);
    }
    case 'DELETE /api/v1/users/me': {
      if (str(body.confirmUsername).toLowerCase() !== me.username.toLowerCase()) {
        return invalid({ confirmUsername: 'Type your username exactly to confirm.' });
      }
      if (!me.oauthOnly && str(body.password) !== me.password) {
        return invalid({
          password: str(body.password) ? 'This password is wrong.' : 'Enter your password.',
        });
      }
      users.delete(me.email);
      for (const [token, user] of sessions) if (user === me) sessions.delete(token);
      return (send(res, 204, undefined, { 'Set-Cookie': clearCookie }), true);
    }
  }
  return false;
}

/** Admin endpoints; false when the route isn't one of them. */
type FakeWorkspace = {
  id: string;
  type: 'CONTEST' | 'COMPANY';
  name: string;
  website: string | null;
  domain: string | null;
  domainException: boolean;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  owner: User;
  ownerEmail: string;
  createdAt: string;
  transfer?: FakeTransfer;
  freeEventsUsed?: number;
};
type FakeTransfer = {
  id: string;
  toEmail: string;
  startedByAdmin: boolean;
  ownerConfirmed: boolean;
  accepted: boolean;
  acceptedBy?: User;
  notBefore: string | null;
  expiresAt: string;
  createdAt: string;
  /** confirm, accept and object links; read by tests via /__fake/transfer-tokens. */
  tokens: { confirm?: string; accept?: string; object?: string };
};
const workspaces: FakeWorkspace[] = [];
const personalProviders = new Set(['gmail.com', 'outlook.com', 'yahoo.com', 'hotmail.com']);

/** Last two labels; enough for the test addresses. */
const mainDomainOf = (email: string) => email.split('@')[1]!.split('.').slice(-2).join('.');

const toTransfer = (w: FakeWorkspace, t: FakeTransfer) => ({
  id: t.id,
  workspaceId: w.id,
  workspaceName: w.name,
  workspaceType: w.type,
  toEmail: t.toEmail,
  startedByAdmin: t.startedByAdmin,
  status: 'OPEN' as const,
  ownerConfirmed: t.ownerConfirmed,
  accepted: t.accepted,
  notBefore: t.notBefore,
  expiresAt: t.expiresAt,
  createdAt: t.createdAt,
});

const toWorkspace = (w: FakeWorkspace) => ({
  transfer: w.transfer ? toTransfer(w, w.transfer) : null,
  id: w.id,
  type: w.type,
  name: w.name,
  website: w.website,
  domain: w.domain,
  status: w.status,
  role: 'OWNER' as const,
  freeEventsLeft: 3 - (w.freeEventsUsed ?? 0),
  createdAt: w.createdAt,
});

const openWorkspacesOf = (user: User) =>
  workspaces
    .filter((w) => w.owner === user && w.status !== 'CLOSED')
    .map((w) => ({ id: w.id, type: w.type, name: w.name, role: 'OWNER' as const }));

/** Contest and company accounts, with the one-per-domain rule (ACC-1, ACC-5). */
function newTransfer(w: FakeWorkspace, toEmail: string, byAdmin: boolean): FakeTransfer {
  const day = 24 * 60 * 60 * 1000;
  return {
    id: randomUUID(),
    toEmail,
    startedByAdmin: byAdmin,
    ownerConfirmed: false,
    accepted: false,
    notBefore: byAdmin ? new Date(Date.now() + 7 * day).toISOString() : null,
    expiresAt: new Date(Date.now() + 7 * day).toISOString(),
    createdAt: new Date().toISOString(),
    tokens: byAdmin ? { accept: randomUUID(), object: randomUUID() } : { confirm: randomUUID() },
  };
}

/** Ownership transfers (ACC-6), with the same order of steps as the real API. */
async function transferRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  const badLink = () => fail(res, 400, 'BAD_TOKEN', 'This link has expired or was already used.');
  const byToken = (kind: 'confirm' | 'accept' | 'object', token: string) =>
    workspaces.find((w) => w.transfer && w.transfer.tokens[kind] === token);

  if (req.method === 'GET' && path === '/__fake/transfer-tokens') {
    const w = workspaces.find((x) => x.id === url.searchParams.get('workspaceId'));
    return (send(res, 200, w?.transfer?.tokens ?? {}), true);
  }
  if (req.method === 'POST' && path === '/api/v1/transfers/confirm') {
    const w = byToken('confirm', str((await readBody(req)).token));
    if (!w) return (badLink(), true);
    w.transfer!.ownerConfirmed = true;
    w.transfer!.tokens = { accept: randomUUID() };
    return (send(res, 200, { workspaceName: w.name, workspaceType: w.type }), true);
  }
  if (req.method === 'POST' && path === '/api/v1/transfers/object') {
    const w = byToken('object', str((await readBody(req)).token));
    if (!w) return (badLink(), true);
    delete w.transfer;
    return (send(res, 204), true);
  }
  if (req.method === 'POST' && path === '/api/v1/transfers/accept') {
    const me = sessionUser(req);
    if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    const w = byToken('accept', str((await readBody(req)).token));
    if (!w) return (badLink(), true);
    if (me.email !== w.transfer!.toEmail)
      return (
        fail(
          res,
          403,
          'NOT_ALLOWED',
          `Sign in with ${w.transfer!.toEmail}, then open the link again.`,
        ),
        true
      );
    w.transfer!.accepted = true;
    w.transfer!.acceptedBy = me;
    w.transfer!.tokens = { ...w.transfer!.tokens, accept: undefined };
    return (send(res, 200, toTransfer(w, w.transfer!)), true);
  }

  const me = sessionUser(req);
  const transferMatch = /^\/api\/v1\/workspaces\/([^/]+)\/transfer$/.exec(path);
  if (transferMatch) {
    if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    const w = workspaces.find((x) => x.id === transferMatch[1] && x.owner === me);
    if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
    if (req.method === 'DELETE') {
      delete w.transfer;
      return (send(res, 204), true);
    }
    const body = await readBody(req);
    const toEmail = str(body.toEmail).trim().toLowerCase();
    if (w.domain && mainDomainOf(toEmail) !== w.domain)
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { toEmail: `Use an email at ${w.domain}.` },
        }),
        true
      );
    if (str(body.password) !== me.password)
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { password: 'This password is wrong.' },
        }),
        true
      );
    if (w.transfer)
      return (
        fail(res, 409, 'TRANSFER_OPEN', 'This account already has a transfer in progress.'),
        true
      );
    w.transfer = newTransfer(w, toEmail, false);
    return (send(res, 201, toTransfer(w, w.transfer)), true);
  }

  if (path.startsWith('/api/v1/admin/transfers')) {
    if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    if (me.role !== 'ADMIN')
      return (fail(res, 403, 'NOT_ALLOWED', "You don't have access to this."), true);
    if (req.method === 'GET') {
      const list = workspaces
        .filter((w) => w.transfer)
        .map((w) => ({
          ...toTransfer(w, w.transfer!),
          fromUsername: w.owner.username,
          ownerEmail: w.ownerEmail,
          toUsername: w.transfer!.acceptedBy?.username ?? null,
        }));
      return (send(res, 200, { transfers: list }), true);
    }
    const body = await readBody(req);
    if (path === '/api/v1/admin/transfers') {
      const w = workspaces.find((x) => x.id === body.workspaceId);
      if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
      w.transfer = newTransfer(w, str(body.toEmail).trim().toLowerCase(), true);
      return (send(res, 201, toTransfer(w, w.transfer)), true);
    }
    const id = path.split('/')[5];
    const w = workspaces.find((x) => x.transfer?.id === id);
    if (!w) return (fail(res, 409, 'ALREADY_DECIDED', 'This transfer is no longer open.'), true);
    const t = w.transfer!;
    const shown = toTransfer(w, t);
    if (body.approve === true) {
      if (!(t.ownerConfirmed || t.startedByAdmin) || !t.accepted || !t.acceptedBy)
        return (fail(res, 403, 'NOT_ALLOWED', 'Still waiting for a step.'), true);
      w.owner = t.acceptedBy;
      w.ownerEmail = t.toEmail;
    }
    delete w.transfer;
    return (send(res, 200, { ...shown, status: body.approve ? 'APPROVED' : 'REJECTED' }), true);
  }
  return false;
}

async function workspaceRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  if (/^\/api\/v1\/workspaces\/[^/]+\/transfer$/.test(url.pathname)) return false;
  const admin = url.pathname.startsWith('/api/v1/admin/workspaces');
  if (!url.pathname.startsWith('/api/v1/workspaces') && !admin) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);

  if (admin) {
    if (me.role !== 'ADMIN')
      return (fail(res, 403, 'NOT_ALLOWED', "You don't have access to this."), true);
    const toAdmin = (w: FakeWorkspace) => {
      const { id, type, name, website, domain, status, freeEventsLeft, createdAt } = toWorkspace(w);
      return {
        ...{ id, type, name, website, domain, status, freeEventsLeft, createdAt },
        ownerUsername: w.owner.username,
        ownerEmail: w.ownerEmail,
        domainException: w.domainException,
      };
    };
    if (req.method === 'GET') {
      const status = url.searchParams.get('status');
      const list = workspaces.filter((w) => !status || w.status === status).map(toAdmin);
      return (send(res, 200, { workspaces: list }), true);
    }
    const w = workspaces.find((x) => x.id === url.pathname.split('/')[5]);
    if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
    const body = await readBody(req);
    if (str(body.reason).trim().length < 1)
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { reason: 'Give a reason.' },
        }),
        true
      );
    if (typeof body.status === 'string') w.status = body.status as FakeWorkspace['status'];
    if (typeof body.domainException === 'boolean') w.domainException = body.domainException;
    audit.push({
      id: randomUUID(),
      actor: { id: me.id, username: me.username },
      action: 'workspace.update',
      targetType: 'workspace',
      targetId: w.id,
      targetName: w.name,
      reason: str(body.reason),
      details: null,
      createdAt: new Date().toISOString(),
    });
    return (send(res, 200, toAdmin(w)), true);
  }

  if (req.method === 'POST' && url.pathname === '/api/v1/workspaces') {
    const body = await readBody(req);
    const type = body.type === 'COMPANY' ? 'COMPANY' : 'CONTEST';
    const email = str(body.email).toLowerCase();
    const name = str(body.name).trim();
    if (name.length < 2)
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { name: 'Use at least 2 characters.' },
        }),
        true
      );
    const domain = mainDomainOf(email);
    const personal = personalProviders.has(domain);
    if (personal && type === 'COMPANY')
      return (
        fail(res, 409, 'WORK_EMAIL_REQUIRED', 'Company accounts need a work email.', {
          fields: { email: 'Use your work email, not a personal one.' },
        }),
        true
      );
    if (
      !personal &&
      workspaces.some((w) => w.type === type && w.domain === domain && !w.domainException)
    )
      return (
        fail(
          res,
          409,
          'ORGANIZATION_REGISTERED',
          `Your organization already has a ${type === 'CONTEST' ? 'contest' : 'company'} account. Ask its owner to add you, or contact us.`,
        ),
        true
      );
    const w: FakeWorkspace = {
      id: randomUUID(),
      type,
      name,
      website: str(body.website) || null,
      domain: personal ? null : domain,
      domainException: false,
      status: personal ? 'PENDING' : 'ACTIVE',
      owner: me,
      ownerEmail: email,
      createdAt: new Date().toISOString(),
    };
    workspaces.push(w);
    return (send(res, 201, toWorkspace(w)), true);
  }

  const [, , , , id, action] = url.pathname.split('/');
  const member = teams
    .get(id ?? '')
    ?.members.find((x) => x.user === me && req.method === 'GET' && !action);
  const w = workspaces.find(
    (x) => x.id === id && (x.owner === me || member) && x.status !== 'CLOSED',
  );
  if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
  if (member) return (send(res, 200, { ...toWorkspace(w), role: member.role }), true);
  if (req.method === 'GET' && !action) return (send(res, 200, toWorkspace(w)), true);
  if (req.method === 'PATCH' && !action) {
    const body = await readBody(req);
    if (typeof body.name === 'string') w.name = body.name.trim();
    if ('website' in body) w.website = (body.website as string | null) ?? null;
    return (send(res, 200, toWorkspace(w)), true);
  }
  if (req.method === 'POST' && action === 'close') {
    w.status = 'CLOSED';
    return (send(res, 204), true);
  }
  return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
}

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

  if (url.pathname === '/api/v1/admin/system') {
    if (req.method === 'PATCH') {
      const body = await readBody(req);
      const judge = fakeJudges.find((j) => j.id === body.judgeId);
      if (!judge) return (fail(res, 404, 'NOT_FOUND', 'No judge has this name.'), true);
      if (str(body.reason).trim().length < 3)
        return (
          fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
            fields: { reason: 'Say why, for the audit log.' },
          }),
          true
        );
      judge.enabled = body.enabled === true;
    }
    return (send(res, 200, systemStatus()), true);
  }
  const rejudge = /^\/api\/v1\/admin\/(questions|submissions)\/([^/]+)\/rejudge$/.exec(
    url.pathname,
  );
  if (req.method === 'POST' && rejudge) {
    const body = await readBody(req);
    if (str(body.reason).trim().length < 3)
      return (fail(res, 400, 'VALIDATION_FAILED', 'Say why, for the audit log.'), true);
    const queued =
      rejudge[1] === 'questions'
        ? fakeSubmissions.filter((x) => x.questionId === rejudge[2] && x.mode === 'SUBMIT').length
        : 1;
    return (send(res, 200, { queued }), true);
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
  timeZone: u.timeZone ?? 'Asia/Kolkata',
  createdAt: u.createdAt,
});

type FakeQuestion = {
  id: string;
  slug: string;
  title: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  topics: string[];
  statement: string;
  params: { name: string; type: string }[];
  returns: string;
  samples: { args: unknown[]; expected: unknown; explanation: string | null }[];
  hints: string[];
  solution: string | null;
};
const fakeQuestions: FakeQuestion[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'add-two-numbers',
    title: 'Add Two Numbers',
    difficulty: 'EASY',
    topics: ['math'],
    statement: 'Return **a + b**.\n\n<img src=x onerror="alert(1)"> is shown as text.',
    params: [
      { name: 'a', type: 'int' },
      { name: 'b', type: 'int' },
    ],
    returns: 'int',
    samples: [
      { args: [1, 2], expected: 3, explanation: '1 + 2 = 3' },
      { args: [-1, 1], expected: 0, explanation: null },
    ],
    hints: ['Use the plus sign.', 'Really, just a + b.'],
    solution: 'Return `a + b`.',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    slug: 'longest-word',
    title: 'Longest Word',
    difficulty: 'MEDIUM',
    topics: ['strings', 'arrays'],
    statement: 'Return the longest word.',
    params: [{ name: 'words', type: 'string[]' }],
    returns: 'string',
    samples: [{ args: [['a', 'abc']], expected: 'abc', explanation: null }],
    hints: [],
    solution: null,
  },
];
const solvedBy = new Map<string, Set<string>>();
type FakeSubmission = {
  id: string;
  userId: string;
  questionId: string;
  mode: 'RUN' | 'SUBMIT';
  attemptId: string | null;
  language: string;
  code: string;
  receivedAt: string;
  polls: number;
};
const fakeSubmissions: FakeSubmission[] = [];

/** A submission without its code and results, as lists show it. */
function summarize(full: ReturnType<typeof judged>) {
  const summary: Partial<ReturnType<typeof judged>> = { ...full };
  delete summary.code;
  delete summary.compileOutput;
  delete summary.tests;
  return summary;
}

const starter = (q: FakeQuestion) => {
  const names = q.params.map((p) => p.name).join(', ');
  return {
    C: `int ${q.slug.replaceAll('-', '_')}(/* ${names} */) {\n    \n}\n`,
    CPP: `class Solution {\npublic:\n    // ${names}\n};\n`,
    JAVA: `class Solution {\n    // ${names}\n}\n`,
    PYTHON: `def solve(${names}):\n    pass\n`,
    JAVASCRIPT: `function solve(${names}) {\n}\n`,
    TYPESCRIPT: `function solve(${names}) {\n}\n`,
  };
};

function judged(s: FakeSubmission, q: FakeQuestion) {
  const done = s.polls >= 1;
  const verdict = !done
    ? null
    : s.code.includes('SYNTAX')
      ? 'COMPILE_ERROR'
      : s.code.includes('WRONG')
        ? 'WRONG_ANSWER'
        : 'ACCEPTED';
  const tests =
    !done || verdict === 'COMPILE_ERROR'
      ? []
      : [
          ...q.samples.map((sample, i) => ({
            position: i + 1,
            isSample: true,
            verdict: verdict === 'WRONG_ANSWER' && i === 0 ? 'WRONG_ANSWER' : 'ACCEPTED',
            timeMs: 4,
            args: sample.args,
            expected: sample.expected,
            returned: verdict === 'WRONG_ANSWER' && i === 0 ? 42 : sample.expected,
            printed: i === 0 ? 'debug line\n' : null,
            errorText: null,
          })),
          ...(s.mode === 'SUBMIT' && verdict === 'ACCEPTED'
            ? [{ position: q.samples.length + 1, isSample: false, verdict: 'ACCEPTED', timeMs: 5 }]
            : []),
        ];
  const total = s.mode === 'RUN' ? q.samples.length : q.samples.length + 1;
  return {
    id: s.id,
    questionId: s.questionId,
    attemptId: s.attemptId,
    mode: s.mode,
    language: s.language,
    status: done ? 'DONE' : 'RUNNING',
    verdict,
    testsPassed: tests.filter((t) => t.verdict === 'ACCEPTED').length,
    testsTotal: total,
    timeMs: done ? 5 : null,
    memoryKb: done ? 8192 : null,
    receivedAt: s.receivedAt,
    judgedAt: done ? s.receivedAt : null,
    code: s.code,
    compileOutput: verdict === 'COMPILE_ERROR' ? 'main.py:1: SyntaxError: invalid syntax' : null,
    tests,
  };
}

const fakeJudges = [
  { id: 'judge-1', enabled: true, slots: 2, online: true },
  { id: 'judge-2', enabled: true, slots: 1, online: false },
];
function systemStatus() {
  const now = Date.now();
  return {
    judges: fakeJudges.map((j) => ({
      ...j,
      lastSeenAt: new Date(now - (j.online ? 5_000 : 3_600_000)).toISOString(),
    })),
    queue: { waiting: 3, running: 1, oldestWaitSeconds: 42 },
    lastHour: { judged: 120, judgeErrors: 1 },
    backups: {
      enabled: true,
      fullCopyAt: new Date(now - 6 * 3_600_000).toISOString(),
      logSentAt: new Date(now - 4 * 60_000).toISOString(),
      diskPercent: 42,
    },
    alerts: [
      {
        kind: 'QUEUE_WAIT',
        message: 'A submission has waited 72 s for a judge (limit 60 s).',
        openedAt: new Date(now - 120_000).toISOString(),
      },
    ],
    recentErrors: [
      {
        submissionId: '00000000-0000-4000-8000-0000000000e1',
        questionTitle: 'Add two numbers',
        judgedAt: new Date(now - 600_000).toISOString(),
        note: 'No judge finished it after 3 tries',
      },
    ],
  };
}

/** Questions and submissions; false when the route isn't one of them. */
async function questionRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  const me = sessionUser(req);
  const q = url.searchParams;

  const history = /^\/api\/v1\/users\/([^/]+)\/ratings$/.exec(path);
  if (req.method === 'GET' && history) {
    const user = [...users.values()].find(
      (u) => u.username.toLowerCase() === decodeURIComponent(history[1]!).toLowerCase(),
    );
    if (!user || user.bannedAt)
      return (fail(res, 404, 'NOT_FOUND', "This person doesn't exist."), true);
    const rating = ratingOf(user.username);
    const higher = [...fakeRatings.keys()].filter((u) => (ratingOf(u) ?? 0) > (rating ?? 0));
    return (
      send(res, 200, {
        rating,
        stars: rating === null ? null : starsOf(rating),
        rank: rating === null ? null : higher.length + 1,
        history: fakeRatings.get(user.username) ?? [],
      }),
      true
    );
  }
  if (req.method === 'GET' && path === '/api/v1/rankings') {
    const page = Math.max(1, Number(q.get('page') ?? '1') || 1);
    const rated = [...fakeRatings.keys()]
      .map((username) => ({ username, rating: ratingOf(username)! }))
      .sort((a, b) => b.rating - a.rating || a.username.localeCompare(b.username));
    const items = rated.map((r) => ({
      rank: rated.filter((o) => o.rating > r.rating).length + 1,
      username: r.username,
      rating: r.rating,
      stars: starsOf(r.rating),
      contests: fakeRatings.get(r.username)!.length,
    }));
    return (
      send(res, 200, {
        items: items.slice((page - 1) * 50, page * 50),
        total: items.length,
        page,
        pageSize: 50,
      }),
      true
    );
  }
  const person = /^\/api\/v1\/users\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && person && person[1] !== 'me') {
    const user = [...users.values()].find(
      (u) => u.username.toLowerCase() === decodeURIComponent(person[1]!).toLowerCase(),
    );
    if (!user || user.bannedAt)
      return (fail(res, 404, 'NOT_FOUND', "This person doesn't exist."), true);
    const solved = [...(solvedBy.get(user.id) ?? [])].map((id) =>
      fakeQuestions.find((x) => x.id === id)!,
    );
    const by = (d: string) => solved.filter((x) => x.difficulty === d).length;
    return (
      send(res, 200, {
        username: user.username,
        rating: ratingOf(user.username),
        ratedContests: fakeRatings.get(user.username)?.length ?? 0,
        createdAt: user.createdAt,
        solved: { total: solved.length, easy: by('EASY'), medium: by('MEDIUM'), hard: by('HARD') },
        streak: { current: solved.length > 0 ? 1 : 0, best: solved.length > 0 ? 1 : 0 },
      }),
      true
    );
  }
  if (req.method === 'GET' && path === '/api/v1/topics') {
    const counts = new Map<string, number>();
    for (const question of fakeQuestions)
      for (const t of question.topics) counts.set(t, (counts.get(t) ?? 0) + 1);
    const topics = [...counts].sort().map(([topic, count]) => ({ topic, count }));
    return (send(res, 200, { topics }), true);
  }
  if (req.method === 'GET' && path === '/api/v1/questions') {
    const solved = me ? (solvedBy.get(me.id) ?? new Set()) : null;
    const text = (q.get('q') ?? '').toLowerCase();
    const list = fakeQuestions
      .filter((x) => !text || x.title.toLowerCase().includes(text))
      .filter((x) => !q.get('difficulty') || x.difficulty === q.get('difficulty'))
      .filter((x) => !q.get('topic') || x.topics.includes(q.get('topic')!))
      .filter(
        (x) => !solved || !q.get('solved') || solved.has(x.id) === (q.get('solved') === 'yes'),
      )
      .map((x) => ({
        id: x.id,
        slug: x.slug,
        title: x.title,
        difficulty: x.difficulty,
        topics: x.topics,
        solved: solved ? solved.has(x.id) : null,
      }));
    return (send(res, 200, { questions: list, total: list.length, page: 1, pageSize: 50 }), true);
  }
  const detail = /^\/api\/v1\/questions\/([a-z0-9-]+)(?:\/(hints)\/(\d+)|\/(solution))?$/.exec(
    path,
  );
  if (req.method === 'GET' && detail) {
    const question = fakeQuestions.find((x) => x.slug === detail[1]);
    if (!question) return (fail(res, 404, 'NOT_FOUND', "This question doesn't exist."), true);
    if ((detail[2] || detail[4]) && !me)
      return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    if (detail[2]) {
      const n = Number(detail[3]);
      const text = question.hints[n - 1];
      if (!text) return (fail(res, 404, 'NOT_FOUND', "This hint doesn't exist."), true);
      return (send(res, 200, { number: n, of: question.hints.length, text }), true);
    }
    if (detail[4]) {
      if (!question.solution) return (fail(res, 404, 'NOT_FOUND', 'No solution.'), true);
      return (send(res, 200, { text: question.solution }), true);
    }
    return (
      send(res, 200, {
        id: question.id,
        slug: question.slug,
        title: question.title,
        difficulty: question.difficulty,
        topics: question.topics,
        solved: me ? (solvedBy.get(me.id)?.has(question.id) ?? false) : null,
        statement: question.statement,
        signature: { name: 'solve', params: question.params, returns: question.returns },
        samples: question.samples,
        starterCode: starter(question),
        timeLimitMs: 2000,
        memoryLimitMb: 256,
        compare: 'EXACT',
        hintCount: question.hints.length,
        hasSolution: question.solution !== null,
      }),
      true
    );
  }

  if (!path.startsWith('/api/v1/submissions')) return false;
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  if (req.method === 'POST' && path === '/api/v1/submissions') {
    const body = await readBody(req);
    const question = fakeQuestions.find((x) => x.id === body.questionId);
    if (!question) return (fail(res, 404, 'NOT_FOUND', "This question doesn't exist."), true);
    const s: FakeSubmission = {
      id: crypto.randomUUID(),
      userId: me.id,
      questionId: question.id,
      mode: body.mode === 'RUN' ? 'RUN' : 'SUBMIT',
      attemptId: typeof body.attemptId === 'string' ? body.attemptId : null,
      language: str(body.language),
      code: str(body.code),
      receivedAt: new Date().toISOString(),
      polls: 0,
    };
    fakeSubmissions.push(s);
    return (send(res, 201, { ...summarize(judged(s, question)), status: 'QUEUED' }), true);
  }
  if (req.method === 'GET' && path === '/api/v1/submissions') {
    const list = fakeSubmissions
      .filter((s) => s.userId === me.id)
      .filter((s) => !q.get('questionId') || s.questionId === q.get('questionId'))
      .filter((s) => !q.get('mode') || s.mode === q.get('mode'))
      .filter((s) => !q.get('attemptId') || s.attemptId === q.get('attemptId'))
      .toReversed()
      .map((s) =>
        summarize(
          judged(
            s,
            fakeQuestions.find((x) => x.id === s.questionId)!,
          ),
        ),
      );
    const named = fakeQuestions
      .filter((x) => list.some((s) => s.questionId === x.id))
      .map((x) => ({ id: x.id, title: x.title, slug: x.slug }));
    return (send(res, 200, { submissions: list, nextCursor: null, questions: named }), true);
  }
  const one = /^\/api\/v1\/submissions\/([^/]+)$/.exec(path);
  const s = one && fakeSubmissions.find((x) => x.id === one[1] && x.userId === me.id);
  if (req.method === 'GET' && s) {
    const question = fakeQuestions.find((x) => x.id === s.questionId)!;
    const result = judged(s, question);
    s.polls += 1;
    if (result.verdict === 'ACCEPTED' && s.mode === 'SUBMIT') {
      const set = solvedBy.get(me.id) ?? new Set<string>();
      set.add(question.id);
      solvedBy.set(me.id, set);
    }
    return (send(res, 200, result), true);
  }
  return (fail(res, 404, 'NOT_FOUND', "This submission doesn't exist."), true);
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

type FakeMcq = {
  id: string;
  title: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  topics: string[];
  statement: string;
  options: { position: number; body: string; isCorrect: boolean }[];
  explanation: string;
};
const fakeMcqs: FakeMcq[] = [
  {
    id: '00000000-0000-4000-8000-0000000000a1',
    title: 'Binary search time',
    difficulty: 'EASY',
    topics: ['arrays'],
    statement: 'How long does binary search take on a sorted array of *n* items?',
    options: [
      { position: 1, body: 'O(n)', isCorrect: false },
      { position: 2, body: 'O(log n)', isCorrect: true },
      { position: 3, body: 'O(1)', isCorrect: false },
    ],
    explanation: 'Each step halves the range, so it takes about log₂ n steps.',
  },
  {
    id: '00000000-0000-4000-8000-0000000000a2',
    title: 'Stack order',
    difficulty: 'EASY',
    topics: ['math'],
    statement: 'Which order does a stack remove items in?',
    options: [
      { position: 1, body: 'Last in, first out', isCorrect: true },
      { position: 2, body: 'First in, first out', isCorrect: false },
    ],
    explanation: 'A stack takes from the top: the newest item leaves first.',
  },
  {
    id: '00000000-0000-4000-8000-0000000000a3',
    title: 'Stable sorts',
    difficulty: 'MEDIUM',
    topics: ['strings'],
    statement: 'Which of these sorts are stable?',
    options: [
      { position: 1, body: 'Merge sort', isCorrect: true },
      { position: 2, body: 'Quick sort (usual version)', isCorrect: false },
      { position: 3, body: 'Insertion sort', isCorrect: true },
    ],
    explanation: 'Merge and insertion sort keep equal items in order; quick sort may not.',
  },
];
type FakeAttempt = {
  id: string;
  userId: string;
  startedAt: string;
  deadlineAt: string;
  finishedAt: string | null;
  minutes: number;
  questions: { type: 'CODING' | 'MCQ'; id: string; points: number }[];
  answers: Map<string, number[]>;
  seconds: Map<string, number>;
  notes: string;
  score: number | null;
  kind?: 'MOCK' | 'HIRING';
  signals?: { kind: 'TAB_HIDDEN' | 'PASTE'; questionId: string; size: number | null }[];
};
const attempts: FakeAttempt[] = [];
const codingPoints = { EASY: 10, MEDIUM: 20, HARD: 30 } as const;

function closeIfExpired(a: FakeAttempt) {
  if (!a.finishedAt && Date.parse(a.deadlineAt) <= Date.now()) {
    a.finishedAt = a.deadlineAt;
    a.score = earnedOf(a).reduce((sum, x) => sum + x, 0);
  }
}

/** Points earned per question: an Accepted Submit before the end, or exactly the right options. */
function earnedOf(a: FakeAttempt): number[] {
  const end = a.finishedAt ?? a.deadlineAt;
  return a.questions.map((q) => {
    if (q.type === 'CODING')
      return fakeSubmissions.some(
        (s) =>
          s.attemptId === a.id &&
          s.questionId === q.id &&
          s.mode === 'SUBMIT' &&
          !s.code.includes('WRONG') &&
          !s.code.includes('SYNTAX') &&
          s.receivedAt <= end,
      )
        ? q.points
        : 0;
    const mcq = fakeMcqs.find((m) => m.id === q.id)!;
    const right = mcq.options.filter((o) => o.isCorrect).map((o) => o.position);
    const chosen = a.answers.get(q.id) ?? [];
    return chosen.length === right.length && right.every((p) => chosen.includes(p)) ? q.points : 0;
  });
}

function mockChoice(user: User, body: Record<string, unknown>) {
  const difficulty = typeof body.difficulty === 'string' ? body.difficulty : null;
  const topics = Array.isArray(body.topics) ? (body.topics as string[]) : [];
  const fits = (x: { difficulty: string; topics: string[] }) =>
    (!difficulty || x.difficulty === difficulty) &&
    (topics.length === 0 || x.topics.some((t) => topics.includes(t)));
  const solved = solvedBy.get(user.id) ?? new Set();
  return {
    coding: fakeQuestions.filter((x) => fits(x) && !solved.has(x.id)),
    mcq: fakeMcqs.filter(fits),
    codingCount: Number(body.codingCount ?? 0),
    mcqCount: Number(body.mcqCount ?? 0),
    minutes: Number(body.minutes ?? 60),
  };
}

function viewOf(a: FakeAttempt) {
  return {
    id: a.id,
    kind: a.kind ?? 'MOCK',
    startedAt: a.startedAt,
    deadlineAt: a.deadlineAt,
    finishedAt: a.finishedAt,
    serverTime: new Date().toISOString(),
    questions: a.questions.map((q, i) => {
      const coding = q.type === 'CODING' ? fakeQuestions.find((x) => x.id === q.id)! : null;
      const mcq = q.type === 'MCQ' ? fakeMcqs.find((x) => x.id === q.id)! : null;
      return {
        position: i + 1,
        points: q.points,
        type: q.type,
        coding: coding && {
          id: coding.id,
          slug: coding.slug,
          title: coding.title,
          difficulty: coding.difficulty,
          topics: coding.topics,
          solved: false,
          statement: coding.statement,
          signature: { name: 'solve', params: coding.params, returns: coding.returns },
          samples: coding.samples,
          starterCode: starter(coding),
          timeLimitMs: 2000,
          memoryLimitMb: 256,
          compare: 'EXACT',
          hintCount: 0,
          hasSolution: false,
        },
        mcq: mcq && {
          id: mcq.id,
          title: mcq.title,
          difficulty: mcq.difficulty,
          statement: mcq.statement,
          multiple: mcq.options.filter((o) => o.isCorrect).length > 1,
          options: mcq.options.map((o) => ({ position: o.position, body: o.body })),
        },
      };
    }),
    answers: [...a.answers].map(([questionId, chosen]) => ({
      questionId,
      chosen,
      secondsSpent: a.seconds.get(questionId) ?? 0,
    })),
  };
}

type FakeMember = { user: User; role: 'RECRUITER' | 'VIEWER' };
type FakeMemberInvite = { id: string; email: string; role: 'RECRUITER' | 'VIEWER'; token: string };
const teams = new Map<string, { members: FakeMember[]; invites: FakeMemberInvite[] }>();
const teamOf = (wid: string) => {
  if (!teams.has(wid)) teams.set(wid, { members: [], invites: [] });
  return teams.get(wid)!;
};
type FakeInvite = {
  id: string;
  eventId: string;
  email: string;
  token: string;
  attemptId: string | null;
};
const hiringInvites: FakeInvite[] = [];
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const notice = [
  'We record when you switch away from this tab and when you paste, and how much you paste.',
  'Your code, answers and time on each question go to the company.',
  'The company sees your results; we delete them 180 days after the test closes.',
];

/** Company teams and hiring tests (HIRE-1 to HIRE-7), close to the real API. */
async function hiringRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  if (req.method === 'GET' && path === '/__fake/hiring-tokens')
    return (
      send(res, 200, {
        member: [...teams.values()].flatMap((t) =>
          t.invites.map((i) => ({ email: i.email, token: i.token })),
        ),
        hiring: hiringInvites.map((i) => ({ email: i.email, token: i.token })),
      }),
      true
    );
  const team =
    /^\/api\/v1\/workspaces\/([^/]+)\/(?:members(?:\/([^/]+))?|member-invites\/([^/]+))$/.exec(
      path,
    );
  const hire =
    /^\/api\/v1\/workspaces\/([^/]+)\/events\/([^/]+)\/(invites|candidates)(?:\/(check|[^/]+))?$/.exec(
      path,
    );
  const tok = /^\/api\/v1\/hiring-invites\/([^/]+)(\/start)?$/.exec(path);
  const accept = path === '/api/v1/member-invites/accept';
  if (!team && !hire && !tok && !accept) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  const notFound = () => (fail(res, 404, 'NOT_FOUND', "This doesn't exist."), true);

  if (accept) {
    const token = str((await readBody(req)).token);
    for (const [wid, t] of teams) {
      const i = t.invites.find((x) => x.token === token);
      if (!i) continue;
      if (i.email !== me.email)
        return (
          fail(
            res,
            403,
            'NOT_ALLOWED',
            `This invitation is for ${i.email}. Sign in with that address.`,
          ),
          true
        );
      t.invites = t.invites.filter((x) => x !== i);
      t.members.push({ user: me, role: i.role });
      const w = workspaces.find((x) => x.id === wid)!;
      return (send(res, 200, { workspaceId: wid, workspaceName: w.name, role: i.role }), true);
    }
    return (fail(res, 400, 'BAD_TOKEN', 'This link has expired or was already used.'), true);
  }

  if (team) {
    const w = workspaces.find((x) => x.id === team[1] && x.type === 'COMPANY');
    const t = teamOf(team[1]!);
    if (!w || (w.owner !== me && !t.members.some((m) => m.user === me))) return notFound();
    const owner = w.owner === me;
    const denied = () => (
      fail(res, 403, 'NOT_ALLOWED', 'Only the owner can change the team.'),
      true
    );
    if (req.method === 'GET' && !team[2] && !team[3])
      return (
        send(res, 200, {
          members: [
            { userId: w.owner.id, username: w.owner.username, email: w.ownerEmail, role: 'OWNER' },
            ...t.members.map((m) => ({
              userId: m.user.id,
              username: m.user.username,
              email: m.user.email,
              role: m.role,
            })),
          ],
          invites: t.invites.map((i) => ({
            id: i.id,
            email: i.email,
            role: i.role,
            expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
          })),
        }),
        true
      );
    if (!owner) return denied();
    if (req.method === 'POST') {
      const body = await readBody(req);
      const email = str(body.email).trim().toLowerCase();
      if (!emailRe.test(email))
        return (
          fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
            fields: { email: 'Enter their email.' },
          }),
          true
        );
      t.invites = t.invites.filter((i) => i.email !== email);
      const i = {
        id: randomUUID(),
        email,
        role: body.role === 'VIEWER' ? ('VIEWER' as const) : ('RECRUITER' as const),
        token: randomUUID() + randomUUID(),
      };
      t.invites.push(i);
      return (
        send(res, 201, { id: i.id, email, role: i.role, expiresAt: new Date().toISOString() }),
        true
      );
    }
    if (team[3]) {
      t.invites = t.invites.filter((i) => i.id !== team[3]);
      return (send(res, 204), true);
    }
    const m = t.members.find((x) => x.user.id === team[2]);
    if (!m) return notFound();
    if (req.method === 'PATCH') {
      m.role = (await readBody(req)).role === 'VIEWER' ? 'VIEWER' : 'RECRUITER';
      return (
        send(res, 200, {
          userId: m.user.id,
          username: m.user.username,
          email: m.user.email,
          role: m.role,
        }),
        true
      );
    }
    t.members = t.members.filter((x) => x !== m);
    return (send(res, 204), true);
  }

  if (tok) {
    const i = hiringInvites.find((x) => x.token === tok[1]);
    const e = i && fakeEvents.find((x) => x.id === i.eventId);
    if (!i || !e)
      return (fail(res, 404, 'NOT_FOUND', 'This link has expired or doesn’t exist.'), true);
    if (i.email !== me.email)
      return (
        fail(
          res,
          403,
          'NOT_ALLOWED',
          `This invitation is for ${i.email}. Sign in with that address, or add it to your account.`,
        ),
        true
      );
    const a = i.attemptId ? attempts.find((x) => x.id === i.attemptId) : undefined;
    if (a) closeIfExpired(a);
    const now = Date.now();
    const state = a
      ? a.finishedAt
        ? 'FINISHED'
        : 'IN_PROGRESS'
      : now < Date.parse(e.startsAt)
        ? 'NOT_OPEN'
        : now >= Date.parse(e.endsAt)
          ? 'CLOSED'
          : 'OPEN';
    if (req.method === 'GET')
      return (
        send(res, 200, {
          company: e.workspace.name,
          title: e.title,
          description: e.description,
          durationMinutes: e.durationMinutes ?? 60,
          opensAt: e.startsAt,
          closesAt: e.endsAt,
          questionCount: e.questions.length,
          state,
          attemptId: i.attemptId,
          notice,
          serverTime: new Date().toISOString(),
        }),
        true
      );
    if ((await readBody(req)).consent !== true)
      return (fail(res, 400, 'VALIDATION_FAILED', 'Agree to the notice to start.'), true);
    if (state !== 'OPEN')
      return (fail(res, 409, 'ATTEMPT_FINISHED', 'You can’t start this test now.'), true);
    const minutes = e.durationMinutes ?? 60;
    const mcq = fakeMcqs[0]!;
    const n: FakeAttempt = {
      id: randomUUID(),
      userId: me.id,
      kind: 'HIRING',
      signals: [],
      startedAt: new Date(now).toISOString(),
      deadlineAt: new Date(now + minutes * 60_000).toISOString(),
      finishedAt: null,
      minutes,
      questions: [{ type: 'MCQ', id: mcq.id, points: 10 }],
      answers: new Map(),
      seconds: new Map(),
      notes: '',
      score: null,
    };
    attempts.push(n);
    i.attemptId = n.id;
    return (send(res, 201, { attemptId: n.id }), true);
  }

  const w = workspaces.find((x) => x.id === hire![1] && x.type === 'COMPANY');
  const e = w && fakeEvents.find((x) => x.id === hire![2] && x.workspace === w);
  if (!w || !e || (w.owner !== me && !teamOf(w.id).members.some((m) => m.user === me)))
    return notFound();
  const mine = hiringInvites.filter((i) => i.eventId === e.id);
  const placesLeft = e.maxPeople - mine.length;
  const stateOf = (i: FakeInvite) => {
    const a = i.attemptId ? attempts.find((x) => x.id === i.attemptId) : undefined;
    if (a) closeIfExpired(a);
    return {
      a,
      state: !a
        ? ('INVITED' as const)
        : a.finishedAt
          ? ('FINISHED' as const)
          : ('IN_PROGRESS' as const),
    };
  };
  const max = e.questions.length * 10 || 10;

  if (hire![3] === 'invites') {
    if (req.method === 'GET' && !hire![4])
      return (
        send(res, 200, {
          placesLeft,
          invites: mine.map((i) => ({
            id: i.id,
            email: i.email,
            state: stateOf(i).state,
            attemptId: i.attemptId,
            sentAt: new Date().toISOString(),
          })),
        }),
        true
      );
    if (req.method === 'DELETE') {
      const i = mine.find((x) => x.id === hire![4] && !x.attemptId);
      if (!i) return notFound();
      hiringInvites.splice(hiringInvites.indexOf(i), 1);
      return (send(res, 204), true);
    }
    const list = ((await readBody(req)).emails as string[]).map((x) => x.trim().toLowerCase());
    const seen = new Set<string>();
    const out = {
      valid: [] as string[],
      invalid: [] as string[],
      repeated: [] as string[],
      alreadyInvited: [] as string[],
      placesLeft,
    };
    for (const x of list) {
      if (!emailRe.test(x)) out.invalid.push(x);
      else if (seen.has(x)) out.repeated.push(x);
      else if (mine.some((i) => i.email === x)) out.alreadyInvited.push(x);
      else out.valid.push(x);
      seen.add(x);
    }
    if (hire![4] === 'check') return (send(res, 200, out), true);
    if (out.invalid.length)
      return (fail(res, 400, 'VALIDATION_FAILED', 'Some addresses aren’t valid.'), true);
    for (const x of out.valid)
      hiringInvites.push({
        id: randomUUID(),
        eventId: e.id,
        email: x,
        token: randomUUID() + randomUUID(),
        attemptId: null,
      });
    for (const x of out.alreadyInvited)
      mine.find((i) => i.email === x)!.token = randomUUID() + randomUUID();
    return (send(res, 201, { sent: out.valid.length + out.alreadyInvited.length }), true);
  }

  // candidates
  const rows = mine.map((i) => {
    const { a, state } = stateOf(i);
    const user = a && [...users.values()].find((u) => u.id === a.userId);
    const signals = a?.signals ?? [];
    return {
      rank: null as number | null,
      attemptId: i.attemptId,
      inviteId: i.id,
      email: i.email,
      username: user?.username ?? null,
      state,
      score: a?.finishedAt ? (a.score ?? 0) : null,
      maxScore: max,
      startedAt: a?.startedAt ?? null,
      secondsUsed: a
        ? Math.round(
            ((a.finishedAt ? Date.parse(a.finishedAt) : Date.now()) - Date.parse(a.startedAt)) /
              1000,
          )
        : null,
      tabSwitches: signals.filter((x) => x.kind === 'TAB_HIDDEN').length,
      pastes: signals.filter((x) => x.kind === 'PASTE').length,
    };
  });
  rows
    .filter((r) => r.state === 'FINISHED')
    .sort((x, y) => (y.score ?? 0) - (x.score ?? 0))
    .forEach((r, k) => (r.rank = k + 1));
  if (!hire![4])
    return (
      send(res, 200, {
        maxScore: max,
        closesAt: e.endsAt,
        deleteAfter: new Date(Date.parse(e.endsAt) + 180 * 864e5).toISOString(),
        items: rows,
      }),
      true
    );
  const inv = mine.find((i) => i.attemptId === hire![4]);
  const a = inv && attempts.find((x) => x.id === inv.attemptId);
  if (!inv || !a) return notFound();
  if (req.method === 'DELETE') {
    if (w.owner !== me)
      return (fail(res, 403, 'NOT_ALLOWED', 'Only the owner can delete candidate data.'), true);
    hiringInvites.splice(hiringInvites.indexOf(inv), 1);
    attempts.splice(attempts.indexOf(a), 1);
    return (send(res, 204), true);
  }
  const earned = earnedOf(a);
  return (
    send(res, 200, {
      attemptId: a.id,
      email: inv.email,
      username: [...users.values()].find((u) => u.id === a.userId)?.username ?? '',
      startedAt: a.startedAt,
      finishedAt: a.finishedAt,
      deadlineAt: a.deadlineAt,
      score: a.score ?? 0,
      maxScore: max,
      questions: a.questions.map((q, k) => {
        const mcq = fakeMcqs.find((x) => x.id === q.id)!;
        const chosen = a.answers.get(q.id) ?? [];
        return {
          position: k + 1,
          type: 'MCQ' as const,
          title: mcq.title,
          points: q.points,
          earned: earned[k] ?? 0,
          secondsSpent: a.seconds.get(q.id) ?? 0,
          verdict: null,
          submits: null,
          code: null,
          language: null,
          options: mcq.options.map((o) => ({
            position: o.position,
            body: o.body,
            isCorrect: o.isCorrect,
            chosen: chosen.includes(o.position),
          })),
        };
      }),
      signals: (a.signals ?? []).map((x) => ({ ...x, occurredAt: new Date().toISOString() })),
    }),
    true
  );
}

/** Mock tests and attempts; false when the route isn't one of them. */
async function mockRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const path = new URL(req.url ?? '', 'http://fake').pathname;
  if (req.method === 'POST' && path === '/__fake/expire') {
    const body = await readBody(req);
    const a = attempts.find((x) => x.id === body.id);
    if (a) a.deadlineAt = new Date(Date.now() + 2000).toISOString();
    return (send(res, a ? 200 : 404, {}), true);
  }
  if (!path.startsWith('/api/v1/mock-tests') && !path.startsWith('/api/v1/attempts')) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  const mine = attempts.filter((a) => a.userId === me.id);
  mine.forEach(closeIfExpired);

  if (req.method === 'POST' && path === '/api/v1/mock-tests/check') {
    const c = mockChoice(me, await readBody(req));
    return (
      send(res, 200, {
        coding: { wanted: c.codingCount, available: Math.min(c.coding.length, c.codingCount) },
        mcq: { wanted: c.mcqCount, available: Math.min(c.mcq.length, c.mcqCount) },
      }),
      true
    );
  }
  if (req.method === 'POST' && path === '/api/v1/mock-tests') {
    const c = mockChoice(me, await readBody(req));
    if (mine.some((a) => !a.finishedAt))
      return (
        fail(res, 409, 'MOCK_RUNNING', 'You already have a mock test running. Finish it first.'),
        true
      );
    if (c.coding.length < c.codingCount || c.mcq.length < c.mcqCount)
      return (
        fail(
          res,
          409,
          'NOT_ENOUGH_QUESTIONS',
          `Only ${c.coding.length} unsolved coding questions and ${c.mcq.length} MCQs match. Choose fewer, or widen the difficulty and topics.`,
        ),
        true
      );
    const now = Date.now();
    const a: FakeAttempt = {
      id: crypto.randomUUID(),
      userId: me.id,
      startedAt: new Date(now).toISOString(),
      deadlineAt: new Date(now + c.minutes * 60_000).toISOString(),
      finishedAt: null,
      minutes: c.minutes,
      questions: [
        ...c.coding.slice(0, c.codingCount).map((x) => ({
          type: 'CODING' as const,
          id: x.id,
          points: codingPoints[x.difficulty],
        })),
        ...c.mcq.slice(0, c.mcqCount).map((x) => ({ type: 'MCQ' as const, id: x.id, points: 2 })),
      ],
      answers: new Map(),
      seconds: new Map(),
      notes: '',
      score: null,
    };
    attempts.push(a);
    return (send(res, 201, viewOf(a)), true);
  }
  if (req.method === 'GET' && path === '/api/v1/mock-tests') {
    const mocks = mine.toReversed().map((a) => ({
      id: a.id,
      startedAt: a.startedAt,
      deadlineAt: a.deadlineAt,
      finishedAt: a.finishedAt,
      minutes: a.minutes,
      questionCount: a.questions.length,
      score: a.score,
      maxScore: a.questions.reduce((sum, q) => sum + q.points, 0),
    }));
    return (send(res, 200, { mocks }), true);
  }

  const m =
    /^\/api\/v1\/attempts\/([^/]+)(?:\/(answers)\/([^/]+)|\/(activity|finish|report|notes))?$/.exec(
      path,
    );
  const a = m && mine.find((x) => x.id === m[1]);
  if (!m || !a) return (fail(res, 404, 'NOT_FOUND', "This test doesn't exist."), true);
  const action = m[2] ?? m[4] ?? '';
  const closed = () =>
    fail(res, 409, 'ATTEMPT_FINISHED', 'This test has finished. Your answers were saved.');

  if (req.method === 'GET' && action === '') return (send(res, 200, viewOf(a)), true);
  if (req.method === 'PUT' && action === 'answers') {
    if (a.finishedAt) return (closed(), true);
    const body = await readBody(req);
    a.answers.set(m[3]!, Array.isArray(body.chosen) ? (body.chosen as number[]) : []);
    return (send(res, 204), true);
  }
  if (req.method === 'POST' && action === 'activity') {
    if (a.finishedAt) return (closed(), true);
    const body = await readBody(req);
    const id = str(body.questionId);
    a.seconds.set(id, (a.seconds.get(id) ?? 0) + Number(body.seconds ?? 0));
    if (a.kind === 'HIRING' && Array.isArray(body.signals))
      for (const x of body.signals as { kind: 'TAB_HIDDEN' | 'PASTE'; size?: number }[])
        (a.signals ??= []).push({ kind: x.kind, questionId: id, size: x.size ?? null });
    return (send(res, 204), true);
  }
  if (req.method === 'POST' && action === 'finish') {
    if (!a.finishedAt) {
      a.finishedAt = new Date().toISOString();
      a.score = earnedOf(a).reduce((sum, x) => sum + x, 0);
    }
    return (send(res, 200, viewOf(a)), true);
  }
  if (req.method === 'GET' && action === 'report') {
    if (!a.finishedAt)
      return (fail(res, 403, 'NOT_ALLOWED', 'The report opens when the test ends.'), true);
    const earned = earnedOf(a);
    return (
      send(res, 200, {
        id: a.id,
        startedAt: a.startedAt,
        finishedAt: a.finishedAt,
        secondsUsed: Math.round((Date.parse(a.finishedAt) - Date.parse(a.startedAt)) / 1000),
        score: a.score,
        maxScore: a.questions.reduce((sum, q) => sum + q.points, 0),
        notes: a.notes,
        questions: a.questions.map((q, i) => {
          const coding = fakeQuestions.find((x) => x.id === q.id);
          const mcq = fakeMcqs.find((x) => x.id === q.id);
          const submits = fakeSubmissions.filter(
            (s) => s.attemptId === a.id && s.questionId === q.id && s.mode === 'SUBMIT',
          );
          const chosen = a.answers.get(q.id) ?? [];
          return {
            position: i + 1,
            questionId: q.id,
            type: q.type,
            title: coding?.title ?? mcq!.title,
            slug: coding?.slug ?? null,
            difficulty: coding?.difficulty ?? mcq!.difficulty,
            points: q.points,
            earned: earned[i],
            secondsSpent: a.seconds.get(q.id) ?? 0,
            submits: coding ? submits.length : null,
            verdict: coding
              ? earned[i]
                ? 'ACCEPTED'
                : submits.length > 0
                  ? 'WRONG_ANSWER'
                  : null
              : null,
            options: mcq
              ? mcq.options.map((o) => ({ ...o, chosen: chosen.includes(o.position) }))
              : null,
            explanation: mcq?.explanation ?? null,
          };
        }),
      }),
      true
    );
  }
  if (req.method === 'PATCH' && action === 'notes') {
    a.notes = str((await readBody(req)).notes);
    return (send(res, 204), true);
  }
  return (fail(res, 404, 'NOT_FOUND', "This test doesn't exist."), true);
}

/** An account's own questions and its contest drafts (CON-1 to CON-4, BILL-1). */
type FakeAccountQuestion = {
  id: string;
  workspaceId: string;
  type: 'CODING' | 'MCQ';
  title: string;
  ready: boolean;
  author: string;
};
type FakeEvent = {
  id: string;
  workspace: FakeWorkspace;
  title: string;
  description: string;
  status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
  scoring: 'POINTS' | 'PENALTY' | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number | null;
  maxPeople: number;
  usedFreeEvent: boolean;
  questions: { questionId: string; points: number }[];
  createdAt: string;
};
const accountQuestions: FakeAccountQuestion[] = [];
const fakeEvents: FakeEvent[] = [];
/** Weekly contests, kept as events of an account only admins reach (RANK-1). */
const weeklyWorkspace: FakeWorkspace = {
  id: 'weekly',
  type: 'CONTEST',
  name: 'Weekly',
  website: null,
  domain: null,
  domainException: false,
  status: 'ACTIVE',
  owner: {} as User,
  ownerEmail: '',
  createdAt: new Date(0).toISOString(),
};
const isWeekly = (e: FakeEvent) => e.workspace === weeklyWorkspace;
/** When ratings were applied, per weekly event id (RANK-2). */
const ratingsApplied = new Map<string, string>();
type RatingStep = {
  slug: string;
  title: string;
  endsAt: string;
  rank: number;
  before: number;
  after: number;
};
/** Rating history per username, oldest first. */
const fakeRatings = new Map<string, RatingStep[]>();
const ratingOf = (username: string) => fakeRatings.get(username)?.at(-1)?.after ?? null;
const starsOf = (r: number) =>
  1 + [1300, 1450, 1600, 1800, 2000, 2250].filter((floor) => r >= floor).length;
/** userId of everyone registered, per event (CON-7). */
const registrations = new Map<string, Map<string, string>>();
type SeededRow = {
  rank?: number;
  username: string;
  solved: number;
  points: number;
  penalty: number;
  lastSolvedSeconds: number | null;
  questions: {
    position: number;
    solvedSeconds: number | null;
    wrongAttempts: number;
    pending: boolean;
  }[];
};
/** Leaderboards set by a test, per slug: scoring itself is tested in the API. */
const seededBoards = new Map<string, SeededRow[]>();
const registeredIn = (e: FakeEvent) => {
  let m = registrations.get(e.id);
  if (!m) registrations.set(e.id, (m = new Map<string, string>()));
  return m;
};

function checklistOf(e: FakeEvent) {
  const hiring = e.workspace.type === 'COMPANY';
  const minutes = (Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000;
  const qs = e.questions.map((x) => accountQuestions.find((q) => q.id === x.questionId)!);
  return [
    { key: 'questions', label: 'Has at least one question', ok: qs.length > 0 },
    hiring
      ? {
          key: 'duration',
          label: 'Each candidate gets 10 to 240 minutes',
          ok: (e.durationMinutes ?? 0) >= 10 && (e.durationMinutes ?? 0) <= 240,
        }
      : {
          key: 'duration',
          label: 'Lasts 15 minutes to 7 days',
          ok: minutes >= 15 && minutes <= 7 * 24 * 60,
        },
    { key: 'start', label: 'Starts in the future', ok: Date.parse(e.startsAt) > Date.now() },
    { key: 'ready', label: 'Every question is ready', ok: qs.every((q) => q.ready) },
  ];
}

function toManagedEvent(e: FakeEvent) {
  return {
    id: e.id,
    kind: isWeekly(e)
      ? ('WEEKLY' as const)
      : e.workspace.type === 'COMPANY'
        ? ('HIRING' as const)
        : ('CLUB' as const),
    workspaceId: isWeekly(e) ? null : e.workspace.id,
    slug: e.id.slice(0, 8),
    title: e.title,
    description: e.description,
    status: e.status,
    scoring: e.scoring,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    durationMinutes: e.durationMinutes,
    maxPeople: isWeekly(e) ? null : e.maxPeople,
    usedFreeEvent: e.usedFreeEvent,
    registered: registeredIn(e).size,
    questions: e.questions.map((x, i) => {
      const q = accountQuestions.find((y) => y.id === x.questionId)!;
      return {
        questionId: q.id,
        title: q.title,
        type: q.type,
        position: i + 1,
        points: x.points,
        missing: q.ready ? [] : ['at least one hidden test'],
        global: false,
      };
    }),
    checklist: checklistOf(e),
    ratingsAppliedAt: ratingsApplied.get(e.id) ?? null,
    createdAt: e.createdAt,
  };
}

function quoteOf(e: FakeEvent) {
  const left = 3 - (e.workspace.freeEventsUsed ?? 0);
  const extraQ = Math.max(0, e.questions.length - 3);
  const extraP = Math.max(0, e.maxPeople - 30);
  if (left > 0 && extraQ === 0 && extraP === 0)
    return { usesFreeEvent: true, freeEventsLeft: left, lines: [], totalPaise: 0, payable: true };
  const lines = [
    { label: 'Base fee', amountPaise: 99_900 },
    ...(extraQ ? [{ label: `${extraQ} extra questions`, amountPaise: extraQ * 10_000 }] : []),
    ...(extraP ? [{ label: `${extraP} extra people`, amountPaise: extraP * 500 }] : []),
  ];
  const totalPaise = lines.reduce((a, l) => a + l.amountPaise, 0);
  return {
    usesFreeEvent: false,
    freeEventsLeft: left,
    lines,
    totalPaise,
    payable: paymentsOn.has(e.workspace.id),
  };
}

type FakeOrder = {
  id: string;
  receiptNumber: string;
  kind: 'PUBLISH' | 'MORE_PLACES';
  status: 'CREATED' | 'PAID' | 'EXPIRED' | 'REFUNDED';
  event: FakeEvent;
  lines: { label: string; amountPaise: number }[];
  amountPaise: number;
  maxQuestions: number;
  maxPeople: number;
  providerPaymentId: string | null;
  applied: boolean | null;
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
};
/**
 * Payments, per account so tests can run side by side: off until a test turns
 * them on (like a server without Razorpay keys), and what the stubbed checkout
 * does with that account's orders: pay them, or close without paying.
 */
const paymentsOn = new Set<string>();
const leaveUnpaid = new Set<string>();
const orders: FakeOrder[] = [];
const prices = new Map([
  ['CONTEST', { basePaise: 99_900, extraQuestionPaise: 10_000, extraPersonPaise: 500 }],
  ['COMPANY', { basePaise: 199_900, extraQuestionPaise: 10_000, extraPersonPaise: 1_000 }],
]);

function toOrder(o: FakeOrder) {
  return {
    id: o.id,
    receiptNumber: o.receiptNumber,
    kind: o.kind,
    status: o.status,
    eventId: o.event.id,
    eventTitle: o.event.title,
    workspaceId: o.event.workspace.id,
    workspaceName: o.event.workspace.name,
    lines: o.lines,
    amountPaise: o.amountPaise,
    maxQuestions: o.maxQuestions,
    maxPeople: o.maxPeople,
    providerPaymentId: o.providerPaymentId,
    applied: o.applied,
    createdAt: o.createdAt,
    paidAt: o.paidAt,
    refundedAt: o.refundedAt,
  };
}

/** The webhook arriving: marks it paid and applies what was bought. */
function fulfil(o: FakeOrder) {
  o.status = 'PAID';
  o.paidAt = new Date().toISOString();
  o.providerPaymentId = `pay_${o.id.slice(0, 12)}`;
  o.applied = true;
  if (o.kind === 'PUBLISH') o.event.status = 'PUBLISHED';
  else o.event.maxPeople = o.maxPeople;
}

async function billingRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  if (req.method === 'POST' && path === '/__fake/payments') {
    const body = await readBody(req);
    const id = str(body.workspaceId);
    paymentsOn.add(id);
    if (body.checkout === 'leave') leaveUnpaid.add(id);
    else leaveUnpaid.delete(id);
    return (send(res, 200, {}), true);
  }
  const admin = /^\/api\/v1\/admin\/(prices|orders)(?:\/([^/]+))?(?:\/(refund))?$/.exec(path);
  if (admin) {
    const me = sessionUser(req);
    if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    if (me.role !== 'ADMIN') return (fail(res, 403, 'FORBIDDEN', 'Admins only.'), true);
    if (admin[1] === 'prices' && req.method === 'GET')
      return (
        send(res, 200, {
          prices: [...prices].map(([workspaceType, p]) => ({ workspaceType, ...p })),
          paymentsOn: paymentsOn.size > 0,
        }),
        true
      );
    if (admin[1] === 'prices' && req.method === 'PUT' && admin[2] && prices.has(admin[2])) {
      const body = await readBody(req);
      const p = {
        basePaise: Number(body.basePaise),
        extraQuestionPaise: Number(body.extraQuestionPaise),
        extraPersonPaise: Number(body.extraPersonPaise),
      };
      prices.set(admin[2], p);
      return (send(res, 200, { workspaceType: admin[2], ...p }), true);
    }
    if (admin[1] === 'orders' && req.method === 'GET' && !admin[2]) {
      const status = url.searchParams.get('status');
      return (
        send(res, 200, {
          orders: orders
            .filter((o) => !status || o.status === status)
            .toReversed()
            .map(toOrder),
        }),
        true
      );
    }
    if (admin[1] === 'orders' && admin[3] === 'refund' && req.method === 'POST') {
      const o = orders.find((x) => x.id === admin[2]);
      if (!o) return (fail(res, 404, 'NOT_FOUND', 'No such order.'), true);
      if (o.status !== 'PAID') return (fail(res, 409, 'CONFLICT', 'Only paid orders.'), true);
      o.status = 'REFUNDED';
      o.refundedAt = new Date().toISOString();
      return (send(res, 200, toOrder(o)), true);
    }
    return false;
  }
  const m =
    /^\/api\/v1\/workspaces\/([^/]+)\/(?:events\/([^/]+)\/orders|orders(?:\/([^/]+))?)$/.exec(path);
  if (!m) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  const w = workspaces.find((x) => x.id === m[1] && x.owner === me);
  if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
  if (m[2] && req.method === 'POST') {
    const e = fakeEvents.find((x) => x.id === m[2] && x.workspace === w);
    if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such event.'), true);
    const body = await readBody(req);
    let lines: FakeOrder['lines'];
    let maxPeople = e.maxPeople;
    if (body.kind === 'MORE_PLACES') {
      maxPeople = Number(body.maxPeople);
      if (!(maxPeople > e.maxPeople))
        return (
          fail(res, 400, 'VALIDATION_FAILED', 'Check the form.', {
            fields: { maxPeople: `Enter more than ${e.maxPeople}.` },
          }),
          true
        );
      const extra = maxPeople - Math.max(30, e.maxPeople);
      if (extra <= 0) {
        e.maxPeople = maxPeople;
        return (send(res, 200, { order: null, checkout: null }), true);
      }
      lines = [{ label: `${extra} extra people`, amountPaise: extra * 500 }];
    } else {
      const quote = quoteOf(e);
      if (!paymentsOn.has(w.id))
        return (fail(res, 503, 'PAID_EVENTS_OFF', 'Paid events are not available yet.'), true);
      lines = quote.lines;
    }
    for (const o of orders) if (o.event === e && o.status === 'CREATED') o.status = 'EXPIRED';
    const id = randomUUID();
    const o: FakeOrder = {
      id,
      receiptNumber: `CP-${id.replaceAll('-', '').slice(-12).toUpperCase()}`,
      kind: body.kind === 'MORE_PLACES' ? 'MORE_PLACES' : 'PUBLISH',
      status: 'CREATED',
      event: e,
      lines,
      amountPaise: lines.reduce((a, l) => a + l.amountPaise, 0),
      maxQuestions: Math.max(3, e.questions.length),
      maxPeople,
      providerPaymentId: null,
      applied: null,
      createdAt: new Date().toISOString(),
      paidAt: null,
      refundedAt: null,
    };
    orders.push(o);
    return (
      send(res, 200, {
        order: toOrder(o),
        checkout: {
          keyId: 'rzp_test_fake',
          providerOrderId: `order_${leaveUnpaid.has(w.id) ? 'leave' : 'pay'}_${id.slice(0, 8)}`,
          amountPaise: o.amountPaise,
          currency: 'INR',
          name: 'CodePlatform',
          description: `${o.kind === 'PUBLISH' ? 'Publish' : 'More places'}: ${e.title}`,
        },
      }),
      true
    );
  }
  if (!m[3] && req.method === 'GET') {
    const left = Math.max(0, 3 - (w.freeEventsUsed ?? 0));
    return (
      send(res, 200, {
        orders: orders
          .filter((o) => o.event.workspace === w && o.paidAt)
          .toReversed()
          .map(toOrder),
        freeEventsLeft: left,
      }),
      true
    );
  }
  const o = orders.find((x) => x.id === m[3] && x.event.workspace === w);
  if (!o) return (fail(res, 404, 'NOT_FOUND', 'No such order.'), true);
  if (req.method === 'GET') {
    // The stubbed checkout said "paid": the webhook lands on the first look.
    if (o.status === 'CREATED' && !leaveUnpaid.has(w.id)) fulfil(o);
    return (send(res, 200, toOrder(o)), true);
  }
  if (req.method === 'DELETE') {
    if (o.status === 'CREATED') o.status = 'EXPIRED';
    return (res.writeHead(204).end(), true);
  }
  return false;
}

async function eventRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  if (req.method === 'POST' && path === '/__fake/account-question') {
    const body = await readBody(req);
    const q: FakeAccountQuestion = {
      id: randomUUID(),
      workspaceId: str(body.workspaceId),
      type: body.type === 'MCQ' ? 'MCQ' : 'CODING',
      title: str(body.title),
      ready: body.ready !== false,
      author: 'fake',
    };
    accountQuestions.push(q);
    return (send(res, 200, { id: q.id }), true);
  }
  if (req.method === 'GET' && path === '/api/v1/authoring/questions') {
    if (!sessionUser(req)) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    // Without an account, admins see platform questions (weekly contests use them).
    const wid = url.searchParams.get('workspaceId') ?? 'platform';
    const list = accountQuestions
      .filter((q) => q.workspaceId === wid)
      .map((q) => ({
        id: q.id,
        type: q.type,
        title: q.title,
        status: 'PRIVATE' as const,
        author: q.author,
        workspaceId: q.workspaceId,
        updatedAt: new Date().toISOString(),
      }));
    return (send(res, 200, { questions: list }), true);
  }
  if (req.method === 'POST' && path === '/__fake/leaderboard') {
    const body = await readBody(req);
    seededBoards.set(str(body.slug), body.rows as SeededRow[]);
    return (send(res, 204), true);
  }
  if (req.method === 'POST' && path === '/__fake/shift-event') {
    const body = await readBody(req);
    const e = fakeEvents.find((x) => x.id.startsWith(str(body.slug)));
    if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such event.'), true);
    e.startsAt = str(body.startsAt);
    e.endsAt = str(body.endsAt);
    return (send(res, 204), true);
  }
  const c =
    /^\/api\/v1\/contests(?:\/([^/]+))?(?:\/(registration|questions|leaderboard))?(?:\/(\d+))?$/.exec(
      path,
    );
  if (c) {
    const now = Date.now();
    const phaseOf = (e: FakeEvent) =>
      now < Date.parse(e.startsAt) ? 'UPCOMING' : now < Date.parse(e.endsAt) ? 'RUNNING' : 'ENDED';
    const summary = (e: FakeEvent) => ({
      slug: e.id.slice(0, 8),
      title: e.title,
      kind: isWeekly(e) ? ('WEEKLY' as const) : ('CLUB' as const),
      host: isWeekly(e) ? null : e.workspace.name,
      scoring: e.scoring ?? 'POINTS',
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      phase: phaseOf(e),
      questionCount: e.questions.length,
      registered: registeredIn(e).size,
      placesLeft: isWeekly(e) ? null : Math.max(0, e.maxPeople - registeredIn(e).size),
      cancelled: false,
    });
    const listed = fakeEvents.filter(
      (e) => e.status === 'PUBLISHED' && e.workspace.type === 'CONTEST',
    );
    if (!c[1]) {
      const phase = url.searchParams.get('phase');
      const contests = listed.map(summary).filter((x) => !phase || x.phase === phase);
      return (send(res, 200, { contests }), true);
    }
    const e = listed.find((x) => x.id.slice(0, 8) === c[1]);
    if (!e) return (fail(res, 404, 'NOT_FOUND', "This contest doesn't exist."), true);
    const me = sessionUser(req);
    const mine = me ? registeredIn(e).get(me.id) : undefined;
    const organizer = me !== undefined && e.workspace.owner === me;
    if (req.method === 'GET' && !c[2])
      return (
        send(res, 200, {
          ...summary(e),
          description: e.description,
          serverTime: new Date().toISOString(),
          registration: mine ? { attemptId: mine, registeredAt: new Date().toISOString() } : null,
          organizer,
        }),
        true
      );
    if (c[2] === 'leaderboard') {
      if (phaseOf(e) === 'UPCOMING')
        return (fail(res, 409, 'EVENT_NOT_STARTED', 'The leaderboard opens at the start.'), true);
      const rows = (seededBoards.get(e.id.slice(0, 8)) ?? []).map((r, i) => ({
        rank: r.rank ?? i + 1,
        username: r.username,
        solved: r.solved,
        points: e.scoring === 'PENALTY' ? null : r.points,
        penalty: e.scoring === 'PENALTY' ? r.penalty : null,
        lastSolvedSeconds: e.scoring === 'PENALTY' ? null : r.lastSolvedSeconds,
        questions: r.questions,
      }));
      const pending = rows.reduce((n, r) => n + r.questions.filter((q) => q.pending).length, 0);
      return (
        send(res, 200, {
          state: phaseOf(e) === 'ENDED' && pending === 0 ? 'FINAL' : 'PROVISIONAL',
          pending,
          scoring: e.scoring ?? 'POINTS',
          questions: e.questions.map((x, i) => ({
            position: i + 1,
            title: accountQuestions.find((q) => q.id === x.questionId)!.title,
            points: x.points,
          })),
          items: rows,
          me: rows.find((r) => r.username === me?.username) ?? null,
          total: rows.length,
          nextCursor: null,
        }),
        true
      );
    }
    if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    if (c[2] === 'registration' && req.method === 'POST') {
      if (mine)
        return (send(res, 200, { attemptId: mine, registeredAt: new Date().toISOString() }), true);
      if (organizer)
        return (fail(res, 403, 'CANNOT_COMPETE', 'People who run a contest can’t enter it.'), true);
      if (phaseOf(e) === 'ENDED')
        return (fail(res, 409, 'EVENT_ENDED', 'This contest has ended.'), true);
      if (registeredIn(e).size >= e.maxPeople)
        return (fail(res, 409, 'EVENT_FULL', 'This contest is full.'), true);
      const id = randomUUID();
      registeredIn(e).set(me.id, id);
      return (send(res, 200, { attemptId: id, registeredAt: new Date().toISOString() }), true);
    }
    if (c[2] === 'registration' && req.method === 'DELETE') {
      if (phaseOf(e) !== 'UPCOMING')
        return (
          fail(res, 409, 'EVENT_LOCKED', 'You can’t withdraw once the contest has started.'),
          true
        );
      registeredIn(e).delete(me.id);
      return (send(res, 204), true);
    }
    if (c[2] === 'questions') {
      if (!mine && !organizer)
        return (
          fail(res, 403, 'NOT_REGISTERED', 'Register for this contest to see its questions.'),
          true
        );
      if (phaseOf(e) === 'UPCOMING')
        return (
          fail(res, 409, 'EVENT_NOT_STARTED', 'Questions open when the contest starts.'),
          true
        );
      if (c[3]) {
        const x = e.questions[Number(c[3]) - 1];
        if (!x) return (fail(res, 404, 'NOT_FOUND', "This question doesn't exist."), true);
        const q = accountQuestions.find((y) => y.id === x.questionId)!;
        return (
          send(res, 200, {
            questionId: q.id,
            position: Number(c[3]),
            points: x.points,
            title: q.title,
            statement: `Return the answer for **${q.title}**.`,
            signature: { name: 'solve', params: [{ name: 'nums', type: 'int[]' }], returns: 'int' },
            samples: [{ args: [[1, 2]], expected: 3, explanation: null }],
            starterCode: {
              C: 'int solve(int* nums, int n) {\n}\n',
              CPP: 'class Solution {\n};\n',
              JAVA: 'class Solution {\n}\n',
              PYTHON: 'def solve(nums):\n    pass\n',
              JAVASCRIPT: 'function solve(nums) {\n}\n',
              TYPESCRIPT: 'function solve(nums: number[]): number {\n}\n',
            },
            timeLimitMs: 2000,
            memoryLimitMb: 256,
            compare: 'EXACT',
          }),
          true
        );
      }
      const questions = e.questions.map((x, i) => ({
        position: i + 1,
        title: accountQuestions.find((q) => q.id === x.questionId)!.title,
        points: x.points,
      }));
      return (send(res, 200, { questions }), true);
    }
  }
  if (req.method === 'POST' && path === '/__fake/weekly') {
    // A published weekly contest that ended an hour ago, with final results.
    const body = await readBody(req);
    const e: FakeEvent = {
      id: randomUUID(),
      workspace: weeklyWorkspace,
      title: str(body.title),
      description: '',
      status: 'PUBLISHED',
      scoring: 'PENALTY',
      startsAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      endsAt: new Date(Date.now() - 3_600_000).toISOString(),
      durationMinutes: null,
      maxPeople: 0,
      usedFreeEvent: false,
      questions: [],
      createdAt: new Date().toISOString(),
    };
    fakeEvents.unshift(e);
    seededBoards.set(e.id.slice(0, 8), body.rows as SeededRow[]);
    return (send(res, 201, { id: e.id }), true);
  }
  const weeklyPath = /^\/api\/v1\/admin\/weekly-contests(\/.*)?$/.exec(path);
  if (weeklyPath) {
    const admin = sessionUser(req);
    if (!admin) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
    if (admin.role !== 'ADMIN')
      return (fail(res, 403, 'NOT_ALLOWED', "You don't have access to this."), true);
    const share = /^\/([^/]+)\/publish-questions$/.exec(weeklyPath[1] ?? '');
    if (req.method === 'POST' && share) {
      const e = fakeEvents.find((x) => x.id === share[1] && isWeekly(x));
      if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such contest.'), true);
      if (Date.now() < Date.parse(e.endsAt))
        return (
          fail(res, 403, 'NOT_ALLOWED', 'Questions can be published once the contest has ended.'),
          true
        );
      // The fake keeps no platform questions on weekly contests.
      return (send(res, 200, { published: [], skipped: [] }), true);
    }
    const apply = /^\/([^/]+)\/apply-ratings$/.exec(weeklyPath[1] ?? '');
    if (req.method === 'POST' && apply) {
      const e = fakeEvents.find((x) => x.id === apply[1] && isWeekly(x));
      if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such contest.'), true);
      if (ratingsApplied.has(e.id))
        return (fail(res, 409, 'ALREADY_DECIDED', 'Ratings are already applied.'), true);
      const rows = seededBoards.get(e.id.slice(0, 8)) ?? [];
      // Scoring is tested in the API; here the top half gains and the rest loses.
      rows.forEach((r, i) => {
        const before = ratingOf(r.username) ?? 1200;
        const steps = fakeRatings.get(r.username) ?? [];
        steps.push({
          slug: e.id.slice(0, 8),
          title: e.title,
          endsAt: e.endsAt,
          rank: r.rank ?? i + 1,
          before,
          after: before + ((rows.length - 1) / 2 - i) * 60,
        });
        fakeRatings.set(r.username, steps);
      });
      ratingsApplied.set(e.id, new Date().toISOString());
      return (send(res, 200, { participants: rows.length }), true);
    }
  }
  const m =
    /^\/api\/v1\/workspaces\/([^/]+)\/events(?:\/([^/]+))?(?:\/(questions|quote|publish|extend|cancel|results|results\.csv))?$/.exec(
      weeklyPath ? `/api/v1/workspaces/weekly/events${weeklyPath[1] ?? ''}` : path,
    );
  if (!m) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);
  const w = weeklyPath
    ? weeklyWorkspace
    : workspaces.find(
        (x) =>
          x.id === m[1] &&
          m[1] !== 'weekly' &&
          (x.owner === me ||
            (req.method === 'GET' && teams.get(x.id)?.members.some((y) => y.user === me))),
      );
  if (!w) return (fail(res, 404, 'NOT_FOUND', 'No such account.'), true);
  if (!m[2]) {
    if (req.method === 'GET')
      return (
        send(res, 200, {
          events: fakeEvents
            .filter((e) => e.workspace === w)
            .map((e) => {
              const { questions, checklist, description, ...rest } = toManagedEvent(e);
              void checklist;
              void description;
              return { ...rest, questionCount: questions.length };
            }),
        }),
        true
      );
    const body = await readBody(req);
    if (str(body.title).trim().length < 3)
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { title: 'Use at least 3 characters.' },
        }),
        true
      );
    const hiring = w.type === 'COMPANY';
    const e: FakeEvent = {
      id: randomUUID(),
      workspace: w,
      title: str(body.title).trim(),
      description: '',
      status: 'DRAFT',
      scoring: hiring ? null : w === weeklyWorkspace ? 'PENALTY' : 'POINTS',
      startsAt: str(body.startsAt),
      endsAt: str(body.endsAt),
      durationMinutes: hiring ? 60 : null,
      maxPeople: 30,
      usedFreeEvent: false,
      questions: [],
      createdAt: new Date().toISOString(),
    };
    fakeEvents.unshift(e);
    return (send(res, 201, toManagedEvent(e)), true);
  }
  const e = fakeEvents.find((x) => x.id === m[2] && x.workspace === w);
  if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such contest.'), true);
  if (req.method === 'GET' && !m[3]) return (send(res, 200, toManagedEvent(e)), true);
  if (req.method === 'GET' && m[3] === 'quote') return (send(res, 200, quoteOf(e)), true);
  if (m[3] === 'results' || m[3] === 'results.csv') {
    if (Date.now() < Date.parse(e.startsAt))
      return (fail(res, 409, 'EVENT_NOT_STARTED', 'Results appear once the contest starts.'), true);
    const rows = seededBoards.get(e.id.slice(0, 8)) ?? [];
    if (m[3] === 'results.csv') {
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="results-${e.id.slice(0, 8)}.csv"`,
      });
      res.end(
        [
          'rank,username,points',
          ...rows.map((r, i) => `${r.rank ?? i + 1},${r.username},${r.points}`),
        ].join('\r\n') + '\r\n',
      );
      return true;
    }
    return (
      send(res, 200, {
        state: Date.now() >= Date.parse(e.endsAt) ? 'FINAL' : 'PROVISIONAL',
        pending: 0,
        scoring: e.scoring ?? 'POINTS',
        questions: e.questions.map((x, i) => ({
          position: i + 1,
          title: accountQuestions.find((q) => q.id === x.questionId)!.title,
          points: x.points,
        })),
        items: rows.map((r, i) => ({
          rank: r.rank ?? i + 1,
          username: r.username,
          solved: r.solved,
          points: r.points,
          penalty: null,
          lastSolvedSeconds: r.lastSolvedSeconds,
          questions: r.questions,
        })),
        total: rows.length,
      }),
      true
    );
  }
  if (req.method === 'POST' && m[3] === 'extend' && e.status === 'PUBLISHED') {
    const endsAt = str((await readBody(req)).endsAt);
    if (Date.parse(endsAt) <= Date.parse(e.endsAt))
      return (
        fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
          fields: { endsAt: 'Choose a time after the current end.' },
        }),
        true
      );
    e.endsAt = endsAt;
    return (send(res, 200, toManagedEvent(e)), true);
  }
  if (req.method === 'POST' && m[3] === 'cancel' && e.status === 'PUBLISHED') {
    if (Date.now() >= Date.parse(e.startsAt))
      return (
        fail(res, 409, 'EVENT_LOCKED', 'A contest can’t be cancelled once it has started.'),
        true
      );
    registeredIn(e).clear();
    if (e.usedFreeEvent) w.freeEventsUsed = Math.max(0, (w.freeEventsUsed ?? 1) - 1);
    e.usedFreeEvent = false;
    e.status = 'CANCELLED';
    return (send(res, 200, toManagedEvent(e)), true);
  }
  if (e.status !== 'DRAFT')
    return (fail(res, 409, 'EVENT_LOCKED', 'Published contests can’t be changed here.'), true);
  if (req.method === 'PATCH') {
    const body = await readBody(req);
    if (typeof body.title === 'string') e.title = body.title;
    if (typeof body.description === 'string') e.description = body.description;
    if (body.scoring === 'POINTS' || body.scoring === 'PENALTY') e.scoring = body.scoring;
    if (typeof body.startsAt === 'string') e.startsAt = body.startsAt;
    if (typeof body.endsAt === 'string') e.endsAt = body.endsAt;
    if (typeof body.durationMinutes === 'number') e.durationMinutes = body.durationMinutes;
    if (typeof body.maxPeople === 'number' && !isWeekly(e)) e.maxPeople = body.maxPeople;
    if (e.scoring === 'PENALTY') e.questions.forEach((q) => (q.points = 1));
    return (send(res, 200, toManagedEvent(e)), true);
  }
  if (req.method === 'DELETE') {
    fakeEvents.splice(fakeEvents.indexOf(e), 1);
    return (send(res, 204), true);
  }
  if (req.method === 'PUT' && m[3] === 'questions') {
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    const body = JSON.parse(raw || '[]') as { questionId: string; points: number }[];
    e.questions = body.map((x) => ({
      questionId: x.questionId,
      points: e.scoring === 'PENALTY' ? 1 : x.points,
    }));
    return (send(res, 200, toManagedEvent(e)), true);
  }
  if (req.method === 'POST' && m[3] === 'publish') {
    const failing = checklistOf(e).filter((c) => !c.ok);
    if (failing.length > 0)
      return (
        fail(
          res,
          409,
          'NOT_READY_TO_PUBLISH',
          `Not ready yet: ${failing.map((c) => c.label.toLowerCase()).join('; ')}.`,
        ),
        true
      );
    const quote = quoteOf(e);
    if (!isWeekly(e) && !quote.usesFreeEvent)
      return (fail(res, 402, 'PAYMENT_REQUIRED', 'This contest needs payment first.'), true);
    if (!isWeekly(e)) {
      w.freeEventsUsed = (w.freeEventsUsed ?? 0) + 1;
      e.usedFreeEvent = true;
    }
    e.status = 'PUBLISHED';
    return (send(res, 200, toManagedEvent(e)), true);
  }
  return (fail(res, 404, 'NOT_FOUND', 'Not found.'), true);
}

type FakeChat = {
  id: string;
  room: string;
  userId: string;
  author: string;
  body: string;
  announcement: boolean;
  createdAt: string;
  deleted: boolean;
};
/** Chat messages and reports (CHAT-1 to CHAT-4); the access rules themselves are tested in the API. */
const chatMessages: FakeChat[] = [];
const chatReports: {
  id: string;
  messageId: string;
  reporter: string;
  reason: string;
  open: boolean;
}[] = [];
const chatListeners = new Map<string, Set<ServerResponse>>();
let chatSeq = 0;
const userById = (id: string) => [...users.values()].find((u) => u.id === id);
const chatId = () =>
  `0190${(++chatSeq).toString(16).padStart(4, '0')}-0000-7000-8000-${randomBytes(6).toString('hex')}`;
const toChat = (m: FakeChat) => ({
  id: m.id,
  author: userById(m.userId) ? m.author : null,
  body: m.body,
  announcement: m.announcement,
  createdAt: m.createdAt,
});
function chatBroadcast(room: string, event: string, data: unknown, id?: string) {
  for (const res of chatListeners.get(room) ?? [])
    res.write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function chatRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '', 'http://fake');
  const path = url.pathname;
  const adminReports = /^\/api\/v1\/admin\/chat-reports(?:\/([^/]+)\/resolve)?$/.exec(path);
  if (!path.startsWith('/api/v1/chat/') && !adminReports) return false;
  const me = sessionUser(req);
  if (!me) return (fail(res, 401, 'NOT_SIGNED_IN', 'Sign in to continue.'), true);

  if (adminReports) {
    if (me.role !== 'ADMIN') return (fail(res, 403, 'NOT_ALLOWED', 'Admins only.'), true);
    if (req.method === 'GET') {
      const open = chatReports.filter((r) => r.open);
      const seen = new Set<string>();
      const reports = open
        .filter((r) => !seen.has(r.messageId) && seen.add(r.messageId))
        .map((r) => {
          const m = chatMessages.find((x) => x.id === r.messageId)!;
          return {
            id: r.id,
            room: m.room,
            roomTitle: fakeQuestions.find((q) => `question-${q.slug}` === m.room)?.title ?? m.room,
            message: { ...toChat(m), deleted: m.deleted },
            reporter: userById(r.reporter)?.username ?? null,
            reason: r.reason,
            reports: open.filter((x) => x.messageId === r.messageId).length,
            createdAt: new Date().toISOString(),
          };
        });
      return (send(res, 200, { reports }), true);
    }
    const report = chatReports.find((r) => r.id === adminReports[1] && r.open);
    if (!report) return (fail(res, 404, 'NOT_FOUND', 'No such open report.'), true);
    const body = await readBody(req);
    const m = chatMessages.find((x) => x.id === report.messageId)!;
    for (const r of chatReports) if (r.messageId === m.id) r.open = false;
    if (body.deleteMessage === true && !m.deleted) {
      m.deleted = true;
      chatBroadcast(m.room, 'deleted', { id: m.id });
    }
    const author = userById(m.userId);
    if (author && typeof body.muteUntil === 'string') author.mutedUntil = body.muteUntil;
    return (send(res, 204), true);
  }

  const byId = /^\/api\/v1\/chat\/messages\/([^/]+)(\/report)?$/.exec(path);
  if (byId) {
    const m = chatMessages.find((x) => x.id === byId[1] && !x.deleted);
    if (!m) return (fail(res, 404, 'NOT_FOUND', 'No such message.'), true);
    if (req.method === 'DELETE') {
      if (m.userId !== me.id && me.role !== 'ADMIN')
        return (fail(res, 403, 'NOT_ALLOWED', 'You can delete only your own messages.'), true);
      m.deleted = true;
      chatBroadcast(m.room, 'deleted', { id: m.id });
      return (send(res, 204), true);
    }
    if (m.userId === me.id)
      return (fail(res, 403, 'NOT_ALLOWED', 'You can’t report your own message.'), true);
    const reason = str((await readBody(req)).reason).trim();
    if (!chatReports.some((r) => r.messageId === m.id && r.reporter === me.id))
      chatReports.push({ id: randomUUID(), messageId: m.id, reporter: me.id, reason, open: true });
    return (send(res, 204), true);
  }

  const r = /^\/api\/v1\/chat\/((question|contest)-([a-z0-9-]{1,80}))\/(messages|stream)$/.exec(
    path,
  );
  if (!r) return (fail(res, 404, 'NOT_FOUND', 'Not a chat room.'), true);
  const [, room, kind, slug, action] = r as unknown as [string, string, string, string, string];
  let title: string;
  let closedReason: string | null = null;
  let organizer = false;
  if (kind === 'question') {
    const q = fakeQuestions.find((x) => x.slug === slug);
    if (!q) return (fail(res, 404, 'NOT_FOUND', 'No such room.'), true);
    title = q.title;
  } else {
    const e = fakeEvents.find((x) => x.id.slice(0, 8) === slug && x.status === 'PUBLISHED');
    if (!e) return (fail(res, 404, 'NOT_FOUND', 'No such room.'), true);
    organizer = e.workspace.owner === me;
    if (!organizer && !registeredIn(e).has(me.id))
      return (
        fail(res, 403, 'NOT_REGISTERED', 'Register for this contest to join its chat.'),
        true
      );
    title = e.title;
    const now = Date.now();
    if (now >= Date.parse(e.startsAt) && now < Date.parse(e.endsAt) && !organizer)
      closedReason = 'While the contest runs, only announcements from its organizers appear here.';
  }
  const visible = () => chatMessages.filter((m) => m.room === room && !m.deleted);

  if (action === 'stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    let set = chatListeners.get(room);
    if (!set) chatListeners.set(room, (set = new Set()));
    set.add(res);
    req.on('close', () => set.delete(res));
    return true;
  }
  if (req.method === 'GET') {
    const all = visible();
    const before = url.searchParams.get('before');
    const end = before ? all.findIndex((m) => m.id === before) : all.length;
    const items = all.slice(Math.max(0, end - 50), end);
    return (
      send(res, 200, {
        room: {
          room,
          kind: kind === 'question' ? 'QUESTION' : 'CONTEST',
          title,
          closedReason,
          canModerate: me.role === 'ADMIN' || organizer,
          canAnnounce: organizer,
          me: me.username,
        },
        items: items.map(toChat),
        hasMore: end - items.length > 0,
      }),
      true
    );
  }
  if (!me.verified)
    return (fail(res, 403, 'EMAIL_NOT_VERIFIED', 'Verify your email to do this.'), true);
  if (me.mutedUntil && Date.parse(me.mutedUntil) > Date.now())
    return (
      fail(res, 403, 'MUTED', 'You’re muted in chat.', { fields: { mutedUntil: me.mutedUntil } }),
      true
    );
  const body = await readBody(req);
  const announcement = body.announcement === true;
  if (announcement && !organizer)
    return (fail(res, 403, 'NOT_ALLOWED', 'Only organizers post announcements.'), true);
  if (closedReason && !organizer) return (fail(res, 403, 'CHAT_CLOSED', closedReason), true);
  const text = str(body.body).trim();
  if (!text)
    return (
      fail(res, 400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
        fields: { body: 'Write something first.' },
      }),
      true
    );
  const m: FakeChat = {
    id: chatId(),
    room,
    userId: me.id,
    author: me.username,
    body: text,
    announcement,
    createdAt: new Date().toISOString(),
    deleted: false,
  };
  chatMessages.push(m);
  chatBroadcast(room, 'message', toChat(m), m.id);
  return (send(res, 201, toChat(m)), true);
}

createServer((req, res) => {
  void (async () => {
    const route = `${req.method} ${req.url?.split('?')[0]}`;
    if (await chatRoute(req, res)) return;
    if (await transferRoute(req, res)) return;
    if (await hiringRoute(req, res)) return;
    if (await billingRoute(req, res)) return;
    if (await eventRoute(req, res)) return;
    if (await workspaceRoute(req, res)) return;
    if (await adminRoute(req, res)) return;
    if (await settingsRoute(req, res)) return;
    if (await questionRoute(req, res)) return;
    if (await mockRoute(req, res)) return;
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
            emails: [
              { email: user.email, isPrimary: true, verified: user.verified },
              ...(user.extras ?? []).map((e) => ({ ...e, isPrimary: false })),
            ],
            signIn: user.oauthOnly ? ['GOOGLE'] : ['PASSWORD'],
            workspaces: openWorkspacesOf(user),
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
          oauthOnly: true,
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

      case 'POST /__fake/verify': {
        const body = await readBody(req);
        const email = str(body.email).toLowerCase();
        for (const user of users.values()) {
          const extra = user.extras?.find((e) => e.email === email);
          if (extra) extra.verified = true;
          if (user.email === email) user.verified = true;
        }
        return send(res, 204, undefined);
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
