import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { profileSchema } from '../../src/contracts/account.js';
import { meSchema, userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { oauthIdentities, sessions, userEmails, users } from '../../src/db/schema/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const newPassword = 'copper-kettle-meadow-77';

describe('settings and account deletion (AUTH-6)', () => {
  const { app, database } = useTestApp();
  const { db } = database;

  let ip = 0;
  const nextIp = () => `198.18.0.${(++ip % 250) + 1}`;

  function call(method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  const cookieOf = (res: { headers: Record<string, unknown> }) =>
    ([] as string[])
      .concat(res.headers['set-cookie'] as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;

  async function person() {
    const tag = randomUUID().slice(0, 8);
    const who = { username: `s${tag}`, email: `s${tag}@example.com` };
    const res = await call('post', '/auth/register')
      .send({ ...who, password })
      .expect(201);
    return { ...who, id: userSchema.parse(res.body).id, cookie: cookieOf(res) };
  }

  const login = (email: string, pw = password) =>
    call('post', '/auth/login').send({ email, password: pw });

  const fields = (res: { body: unknown }) => errorBodySchema.parse(res.body).error.fields;

  /** As if this session signed in long ago. */
  const ageSessions = (userId: string) =>
    db
      .update(sessions)
      .set({ createdAt: sql`now() - interval '1 hour'` })
      .where(eq(sessions.userId, userId));

  /** Turns the person into one who only uses Google. */
  const googleOnly = async (userId: string) => {
    await db.update(users).set({ passwordHash: null }).where(eq(users.id, userId));
    await db
      .insert(oauthIdentities)
      .values({ provider: 'GOOGLE', providerId: randomUUID(), userId });
  };

  describe('PATCH /users/me', () => {
    test('changes the username and time zone', async () => {
      const me = await person();
      const name = `r${randomUUID().slice(0, 8)}`;
      const res = await call('patch', '/users/me', me.cookie)
        .send({ username: name, timeZone: 'Europe/London' })
        .expect(200);
      expect(userSchema.parse(res.body)).toMatchObject({
        username: name,
        timeZone: 'Europe/London',
      });
      // The session sees it at once.
      const after = await call('get', '/auth/me', me.cookie).expect(200);
      expect(meSchema.parse(after.body).user.username).toBe(name);
    });

    test('refuses a taken, reserved or badly formed username, and an unknown time zone', async () => {
      const me = await person();
      const other = await person();
      const taken = await call('patch', '/users/me', me.cookie)
        .send({ username: other.username.toUpperCase() })
        .expect(409);
      expect(errorCode(taken)).toBe('USERNAME_TAKEN');

      const reserved = await call('patch', '/users/me', me.cookie)
        .send({ username: 'deleted-abc' })
        .expect(400);
      expect(fields(reserved)).toEqual({ username: 'This username is reserved.' });

      const zone = await call('patch', '/users/me', me.cookie)
        .send({ timeZone: 'Mars/Olympus' })
        .expect(400);
      expect(fields(zone)).toEqual({ timeZone: 'Pick a time zone from the list.' });

      await call('patch', '/users/me', me.cookie).send({}).expect(400);
    });

    test('keeping the same username is fine', async () => {
      const me = await person();
      await call('patch', '/users/me', me.cookie).send({ username: me.username }).expect(200);
    });

    test('the main email must be a verified address on the account', async () => {
      const me = await person();
      const extra = `x${randomUUID().slice(0, 8)}@example.com`;
      await call('post', '/auth/emails', me.cookie).send({ email: extra }).expect(201);

      const unverified = await call('patch', '/users/me', me.cookie)
        .send({ primaryEmail: extra })
        .expect(400);
      expect(fields(unverified)).toEqual({
        primaryEmail: 'Verify this email before making it your main one.',
      });

      await db
        .update(userEmails)
        .set({ verifiedAt: new Date() })
        .where(eq(userEmails.email, extra));
      await call('patch', '/users/me', me.cookie)
        .send({ primaryEmail: extra.toUpperCase() })
        .expect(200);
      const after = meSchema.parse((await call('get', '/auth/me', me.cookie).expect(200)).body);
      expect(after.emails[0]).toMatchObject({ email: extra, isPrimary: true });
      expect(after.emails.filter((e) => e.isPrimary)).toHaveLength(1);

      const elsewhere = await call('patch', '/users/me', me.cookie)
        .send({ primaryEmail: 'nobody@example.com' })
        .expect(400);
      expect(fields(elsewhere)).toEqual({ primaryEmail: "This email isn't on your account." });
    });
  });

  describe('DELETE /auth/emails/:email', () => {
    test('removes an extra address but never the main one', async () => {
      const me = await person();
      const extra = `x${randomUUID().slice(0, 8)}@example.com`;
      await call('post', '/auth/emails', me.cookie).send({ email: extra }).expect(201);

      const main = await call(
        'delete',
        `/auth/emails/${encodeURIComponent(me.email)}`,
        me.cookie,
      ).expect(403);
      expect(errorCode(main)).toBe('NOT_ALLOWED');

      await call('delete', `/auth/emails/${encodeURIComponent(extra)}`, me.cookie).expect(204);
      await call('delete', `/auth/emails/${encodeURIComponent(extra)}`, me.cookie).expect(404);
      // Someone else can now use it.
      const other = await person();
      await call('post', '/auth/emails', other.cookie).send({ email: extra }).expect(201);
    });
  });

  describe('POST /auth/password/change', () => {
    test('needs the current password, then ends the other sessions only', async () => {
      const me = await person();
      const elsewhere = cookieOf(await login(me.email).expect(200));

      const wrong = await call('post', '/auth/password/change', me.cookie)
        .send({ currentPassword: 'not-it-at-all', newPassword })
        .expect(400);
      expect(fields(wrong)).toEqual({ currentPassword: 'This password is wrong.' });

      const weak = await call('post', '/auth/password/change', me.cookie)
        .send({ currentPassword: password, newPassword: 'password123' })
        .expect(400);
      expect(fields(weak)?.newPassword).toBeDefined();

      await call('post', '/auth/password/change', me.cookie)
        .send({ currentPassword: password, newPassword })
        .expect(204);
      await call('get', '/auth/me', me.cookie).expect(200);
      await call('get', '/auth/me', elsewhere).expect(401);
      await login(me.email).expect(401);
      await login(me.email, newPassword).expect(200);
    });

    test('someone with only Google sets a first password after a recent sign-in', async () => {
      const me = await person();
      await googleOnly(me.id);
      expect(meSchema.parse((await call('get', '/auth/me', me.cookie)).body).signIn).toEqual([
        'GOOGLE',
      ]);

      await ageSessions(me.id);
      const old = await call('post', '/auth/password/change', me.cookie)
        .send({ newPassword })
        .expect(403);
      expect(errorBodySchema.parse(old.body).error.message).toMatch(/within 15 minutes/);

      await db
        .update(sessions)
        .set({ createdAt: sql`now()` })
        .where(eq(sessions.userId, me.id));
      await call('post', '/auth/password/change', me.cookie).send({ newPassword }).expect(204);
      expect(meSchema.parse((await call('get', '/auth/me', me.cookie)).body).signIn).toEqual([
        'PASSWORD',
        'GOOGLE',
      ]);
    });
  });

  describe('DELETE /users/me', () => {
    test('removes everything personal; the row stays as deleted-… (AC-AUTH-6.1)', async () => {
      const me = await person();
      await db
        .insert(oauthIdentities)
        .values({ provider: 'GITHUB', providerId: randomUUID(), userId: me.id });
      const elsewhere = cookieOf(await login(me.email).expect(200));

      const res = await call('delete', '/users/me', me.cookie)
        .send({ password, confirmUsername: me.username })
        .expect(204);
      expect(String(res.headers['set-cookie'])).toMatch(/__Host-session=;/);

      const [row] = await db.select().from(users).where(eq(users.id, me.id));
      expect(row?.username).toMatch(/^deleted-[0-9a-f]{12}$/);
      expect(row?.passwordHash).toBeNull();
      expect(row?.deletedAt).not.toBeNull();
      expect(await db.select().from(userEmails).where(eq(userEmails.userId, me.id))).toEqual([]);
      expect(
        await db.select().from(oauthIdentities).where(eq(oauthIdentities.userId, me.id)),
      ).toEqual([]);
      expect(await db.select().from(sessions).where(eq(sessions.userId, me.id))).toEqual([]);

      await call('get', '/auth/me', elsewhere).expect(401);
      await login(me.email).expect(401);
      await call('get', `/users/${me.username}`).expect(404);
      // The address and username are free again.
      await call('post', '/auth/register')
        .send({ username: me.username, email: me.email, password })
        .expect(201);
    });

    test('needs the username typed and the right password', async () => {
      const me = await person();
      const typo = await call('delete', '/users/me', me.cookie)
        .send({ password, confirmUsername: 'someone' })
        .expect(400);
      expect(fields(typo)).toEqual({ confirmUsername: 'Type your username exactly to confirm.' });

      const wrong = await call('delete', '/users/me', me.cookie)
        .send({ password: 'not-it-at-all', confirmUsername: me.username })
        .expect(400);
      expect(fields(wrong)).toEqual({ password: 'This password is wrong.' });
      await call('get', '/auth/me', me.cookie).expect(200);
    });

    test('without a password it needs a sign-in from the last 15 minutes', async () => {
      const me = await person();
      await googleOnly(me.id);
      await ageSessions(me.id);
      await call('delete', '/users/me', me.cookie)
        .send({ confirmUsername: me.username })
        .expect(403);

      await db
        .update(sessions)
        .set({ createdAt: sql`now()` })
        .where(eq(sessions.userId, me.id));
      await call('delete', '/users/me', me.cookie)
        .send({ confirmUsername: me.username })
        .expect(204);
    });

    test('admins are refused', async () => {
      const me = await person();
      await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, me.id));
      const res = await call('delete', '/users/me', me.cookie)
        .send({ password, confirmUsername: me.username })
        .expect(403);
      expect(errorCode(res)).toBe('NOT_ALLOWED');
    });
  });

  describe('GET /users/:username', () => {
    test('anyone can see a profile, in any letter case; banned people are hidden', async () => {
      const me = await person();
      const res = await call('get', `/users/${me.username.toUpperCase()}`).expect(200);
      expect(profileSchema.parse(res.body)).toMatchObject({
        username: me.username,
        rating: null,
        ratedContests: 0,
      });
      expect(res.body).not.toHaveProperty('email');

      await db.update(users).set({ bannedAt: new Date() }).where(eq(users.id, me.id));
      await call('get', `/users/${me.username}`).expect(404);
    });
  });
});
