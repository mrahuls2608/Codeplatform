import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { meSchema, userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { sessions, users } from '../../src/db/schema/index.js';
import { deleteExpiredSessions, hashToken } from '../../src/modules/auth/sessions.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';

describe('accounts and sessions', () => {
  const { app, database } = useTestApp();

  /** Each test gets its own client IP so per-IP limits don't leak between tests. */
  let ipCounter = 0;
  const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

  function unique() {
    const tag = randomUUID().slice(0, 8);
    return { username: `u${tag}`, email: `u${tag}@example.com` };
  }

  function post(path: string, body: object, opts: { ip?: string; cookie?: string } = {}) {
    const req = request(app)
      .post(`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', opts.ip ?? nextIp());
    if (opts.cookie) req.set('Cookie', opts.cookie);
    return req.send(body);
  }

  function getMe(cookie?: string) {
    const req = request(app).get('/api/v1/auth/me').set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  /** The `name=value` part of the session Set-Cookie header. */
  function sessionCookie(res: { headers: Record<string, unknown> }): string {
    const header = ([] as string[]).concat((res.headers['set-cookie'] as string[]) ?? []);
    const line = header.find((h) => h.startsWith('__Host-session='));
    if (!line) throw new Error('no session cookie');
    return line.split(';')[0]!;
  }

  async function registerUser(overrides: Partial<{ username: string; email: string }> = {}) {
    const who = { ...unique(), ...overrides };
    const res = await post('/auth/register', { ...who, password }).expect(201);
    return { ...who, cookie: sessionCookie(res), id: userSchema.parse(res.body).id };
  }

  describe('POST /auth/register', () => {
    test('creates the account, signs in and sets a safe cookie', async () => {
      const who = unique();
      const res = await post('/auth/register', { ...who, password }).expect(201);

      const user = userSchema.parse(res.body);
      expect(user).toMatchObject({
        username: who.username,
        role: 'USER',
        timeZone: 'Asia/Kolkata',
      });

      const line = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[])[0]!;
      expect(line).toMatch(/^__Host-session=[A-Za-z0-9_-]{43};/);
      expect(line).toMatch(/; Path=\//);
      expect(line).toMatch(/; HttpOnly/);
      expect(line).toMatch(/; Secure/);
      expect(line).toMatch(/; SameSite=Lax/);
      expect(line).toMatch(/; Max-Age=1209600/);
      expect(line).not.toMatch(/Domain=/);
    });

    test('stores only an Argon2id hash and the hash of the session token', async () => {
      const { id, cookie } = await registerUser();
      const [row] = await database.db.select().from(users).where(eq(users.id, id));
      expect(row!.passwordHash).toMatch(/^\$argon2id\$/);
      expect(row!.passwordHash).not.toContain(password);

      const token = cookie.split('=')[1]!;
      const stored = await database.db.select().from(sessions).where(eq(sessions.userId, id));
      expect(stored).toHaveLength(1);
      expect(stored[0]!.tokenHash.equals(hashToken(token))).toBe(true);
    });

    test('AC-AUTH-1.2: an email already used, in any letter case, is refused', async () => {
      const first = await registerUser();
      const res = await post('/auth/register', {
        username: unique().username,
        email: `  ${first.email.toUpperCase()} `,
        password,
      }).expect(409);
      const body = errorBodySchema.parse(res.body);
      expect(body.error.code).toBe('EMAIL_TAKEN');
      expect(body.error.fields?.email).toMatch(/already registered/);
    });

    test('a username already used, in any letter case, is refused', async () => {
      const first = await registerUser();
      const res = await post('/auth/register', {
        username: first.username.toUpperCase(),
        email: unique().email,
        password,
      }).expect(409);
      const body = errorBodySchema.parse(res.body);
      expect(body.error.code).toBe('USERNAME_TAKEN');
      expect(body.error.fields?.username).toMatch(/taken/);
    });

    test('reports every field problem at once', async () => {
      const res = await post('/auth/register', {
        username: 'admin',
        email: 'not-an-email',
        password: 'password123',
      }).expect(400);
      const body = errorBodySchema.parse(res.body);
      expect(body.error.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(body.error.fields ?? {})).toContain('email');
    });

    test('a common password and a reserved username are refused with field messages', async () => {
      const res = await post('/auth/register', {
        username: 'Support',
        email: unique().email,
        password: 'Password123',
      }).expect(400);
      const { fields } = errorBodySchema.parse(res.body).error;
      expect(fields?.username).toMatch(/reserved/);
      expect(fields?.password).toMatch(/common/);
    });

    test('unknown fields are refused, so a client cannot set its own role', async () => {
      const res = await post('/auth/register', { ...unique(), password, role: 'ADMIN' }).expect(
        400,
      );
      expect(errorCode(res)).toBe('VALIDATION_FAILED');
    });

    test('writes without the site Origin are refused', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .set('X-Forwarded-For', nextIp())
        .send({ ...unique(), password })
        .expect(403);
      expect(errorCode(res)).toBe('BAD_ORIGIN');
    });

    test('allows 5 sign-ups an hour from one address', async () => {
      const ip = nextIp();
      for (let i = 0; i < 5; i++) {
        await post('/auth/register', { ...unique(), password }, { ip }).expect(201);
      }
      const res = await post('/auth/register', { ...unique(), password }, { ip }).expect(429);
      expect(errorCode(res)).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('POST /auth/login', () => {
    test('signs in with the right password, in any email letter case', async () => {
      const who = await registerUser();
      const res = await post('/auth/login', { email: who.email.toUpperCase(), password }).expect(
        200,
      );
      expect(userSchema.parse(res.body).id).toBe(who.id);
      const me = await getMe(sessionCookie(res)).expect(200);
      expect(meSchema.parse(me.body).user.id).toBe(who.id);
    });

    test('AC-AUTH-3.2: a wrong password and an unknown email look the same', async () => {
      const who = await registerUser();
      const wrong = await post('/auth/login', { email: who.email, password: 'wrong-password-1' });
      const unknown = await post('/auth/login', { email: unique().email, password });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      const a = errorBodySchema.parse(wrong.body).error;
      const b = errorBodySchema.parse(unknown.body).error;
      expect(a.code).toBe('WRONG_CREDENTIALS');
      expect({ code: a.code, message: a.message }).toEqual({ code: b.code, message: b.message });
      expect(wrong.headers['set-cookie']).toBeUndefined();
    });

    test('after 5 wrong passwords for one email from one address, even the right one waits', async () => {
      const who = await registerUser();
      const ip = nextIp();
      for (let i = 0; i < 5; i++) {
        await post(
          '/auth/login',
          { email: who.email, password: 'wrong-password-1' },
          { ip },
        ).expect(401);
      }
      const res = await post('/auth/login', { email: who.email, password }, { ip }).expect(429);
      expect(errorCode(res)).toBe('TOO_MANY_REQUESTS');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);

      // Another address is not blocked by those failures.
      await post('/auth/login', { email: who.email, password }).expect(200);
    });

    test('right passwords do not count towards the failure limit', async () => {
      const who = await registerUser();
      const ip = nextIp();
      for (let i = 0; i < 6; i++) {
        await post('/auth/login', { email: who.email, password }, { ip }).expect(200);
      }
    });

    test('a banned person gets NOT_ALLOWED, but only with the right password', async () => {
      const who = await registerUser();
      await database.db
        .update(users)
        .set({ bannedAt: sql`now()` })
        .where(eq(users.id, who.id));

      const wrong = await post('/auth/login', { email: who.email, password: 'wrong-password-1' });
      expect(errorCode(wrong)).toBe('WRONG_CREDENTIALS');
      const right = await post('/auth/login', { email: who.email, password }).expect(403);
      expect(errorCode(right)).toBe('NOT_ALLOWED');

      // Their existing session stops working too.
      await getMe(who.cookie).expect(401);
    });

    test('admins cannot use password sign-in', async () => {
      const who = await registerUser();
      await database.db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, who.id));
      const res = await post('/auth/login', { email: who.email, password }).expect(403);
      const body = errorBodySchema.parse(res.body).error;
      expect(body.code).toBe('NOT_ALLOWED');
      expect(body.message).toMatch(/Google or GitHub/);
    });

    test('an empty password is a validation error, not a failed sign-in', async () => {
      const res = await post('/auth/login', { email: unique().email, password: '' }).expect(400);
      expect(errorBodySchema.parse(res.body).error.fields?.password).toMatch(/Enter your password/);
    });
  });

  describe('sessions', () => {
    test('AC-AUTH-3.1: after signing out, the old cookie no longer works', async () => {
      const who = await registerUser();
      await getMe(who.cookie).expect(200);

      const out = await post('/auth/logout', {}, { cookie: who.cookie }).expect(204);
      const cleared = ([] as string[]).concat(out.headers['set-cookie'] as unknown as string[]);
      expect(cleared[0]).toMatch(/^__Host-session=;/);
      expect(cleared[0]).toMatch(/Expires=Thu, 01 Jan 1970/);

      const again = await getMe(who.cookie).expect(401);
      expect(errorCode(again)).toBe('NOT_SIGNED_IN');
    });

    test('signing out needs a session', async () => {
      const res = await post('/auth/logout', {}).expect(401);
      expect(errorCode(res)).toBe('NOT_SIGNED_IN');
    });

    test('signing out ends only that session', async () => {
      const who = await registerUser();
      const second = sessionCookie(
        await post('/auth/login', { email: who.email, password }).expect(200),
      );
      await post('/auth/logout', {}, { cookie: who.cookie }).expect(204);
      await getMe(second).expect(200);
    });

    test('/auth/me returns the person, their emails and no workspaces yet', async () => {
      const who = await registerUser();
      const res = await getMe(who.cookie).expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const me = meSchema.parse(res.body);
      expect(me.user).toMatchObject({ id: who.id, username: who.username });
      expect(me.emails).toEqual([{ email: who.email, isPrimary: true, verified: false }]);
      expect(me.workspaces).toEqual([]);
    });

    test('no cookie, a made-up cookie or an oversized cookie means signed out', async () => {
      await getMe().expect(401);
      await getMe(`__Host-session=${'x'.repeat(43)}`).expect(401);
      await getMe(`__Host-session=${'x'.repeat(500)}`).expect(401);
    });

    test('an expired session is refused', async () => {
      const who = await registerUser();
      await database.db
        .update(sessions)
        .set({ expiresAt: sql`now() - interval '1 second'` })
        .where(eq(sessions.userId, who.id));
      await getMe(who.cookie).expect(401);
    });

    test('a session with under 13 days left is renewed to 14 days with a fresh cookie', async () => {
      const who = await registerUser();
      const fresh = await getMe(who.cookie).expect(200);
      expect(fresh.headers['set-cookie']).toBeUndefined();

      await database.db
        .update(sessions)
        .set({ expiresAt: sql`now() + interval '2 days'` })
        .where(eq(sessions.userId, who.id));
      const renewed = await getMe(who.cookie).expect(200);
      expect(sessionCookie(renewed)).toBe(who.cookie);

      const [row] = await database.db
        .select({
          daysLeft: sql<number>`extract(epoch from ${sessions.expiresAt} - now()) / 86400`,
        })
        .from(sessions)
        .where(eq(sessions.userId, who.id));
      expect(Number(row!.daysLeft)).toBeGreaterThan(13.9);
    });

    test('deleteExpiredSessions removes ended sessions and keeps live ones', async () => {
      const ended = await registerUser();
      const live = await registerUser();
      await database.db
        .update(sessions)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(sessions.userId, ended.id));

      expect(await deleteExpiredSessions(database.db)).toBeGreaterThanOrEqual(1);
      const left = await database.db.select().from(sessions).where(eq(sessions.userId, ended.id));
      expect(left).toHaveLength(0);
      await getMe(live.cookie).expect(200);
    });
  });
});
