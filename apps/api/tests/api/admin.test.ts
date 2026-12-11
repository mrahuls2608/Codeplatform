import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { adminUserListSchema, adminUserSchema, auditLogSchema } from '../../src/contracts/admin.js';
import { userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { auditLog, oauthIdentities, sessions, users } from '../../src/db/schema/index.js';
import { changeUser } from '../../src/modules/admin/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';

describe('admin: people, roles, bans and the audit log', () => {
  // Its own database, because these tests change who the admins are.
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;

  let ipCounter = 0;
  const nextIp = () => `203.0.113.${(++ipCounter % 250) + 1}`;

  function call(method: 'get' | 'patch' | 'post', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  async function person(role: 'USER' | 'REVIEWER' | 'ADMIN' = 'USER') {
    const tag = randomUUID().slice(0, 8);
    const who = { username: `a${tag}`, email: `a${tag}@example.com` };
    const res = await call('post', '/auth/register')
      .send({ ...who, password })
      .expect(201);
    const header = ([] as string[]).concat(
      (res.headers['set-cookie'] as unknown as string[]) ?? [],
    );
    const cookie = header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    if (role !== 'USER') await db.update(users).set({ role }).where(eq(users.id, id));
    return { ...who, id, cookie };
  }

  const connectGoogle = (userId: string) =>
    db.insert(oauthIdentities).values({ provider: 'GOOGLE', providerId: randomUUID(), userId });

  const auditFor = (targetId: string) =>
    db.select().from(auditLog).where(eq(auditLog.targetId, targetId)).orderBy(auditLog.id);

  describe('who can use the admin endpoints (docs/security.md, section 6)', () => {
    const endpoints = [
      { method: 'get', path: () => '/admin/users' },
      { method: 'get', path: (id: string) => `/admin/users/${id}` },
      {
        method: 'patch',
        path: (id: string) => `/admin/users/${id}`,
        body: { banned: true, reason: 'test' },
      },
      { method: 'get', path: () => '/admin/audit-log' },
    ] as const;

    test.each(endpoints)('$method $path: guests 401, users and reviewers 403', async (endpoint) => {
      const target = await person();
      const user = await person();
      const reviewer = await person('REVIEWER');
      const body = 'body' in endpoint ? endpoint.body : undefined;
      const path = endpoint.path(target.id);

      const guest = await call(endpoint.method, path).send(body);
      expect(guest.status).toBe(401);
      expect(errorCode(guest)).toBe('NOT_SIGNED_IN');

      for (const who of [user, reviewer]) {
        const res = await call(endpoint.method, path, who.cookie).send(body);
        expect(res.status).toBe(403);
        expect(errorCode(res)).toBe('NOT_ALLOWED');
      }
      // Nothing changed.
      const [row] = await db.select().from(users).where(eq(users.id, target.id));
      expect(row?.bannedAt).toBeNull();
    });

    test('a role change counts on the next request, without signing in again', async () => {
      const someone = await person();
      await call('get', '/admin/users', someone.cookie).expect(403);
      await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, someone.id));
      await call('get', '/admin/users', someone.cookie).expect(200);
    });
  });

  describe('GET /admin/users', () => {
    test('finds people by part of a username or email, in any letter case', async () => {
      const admin = await person('ADMIN');
      const target = await person();

      const byName = await call(
        'get',
        `/admin/users?q=${target.username.slice(2).toUpperCase()}`,
        admin.cookie,
      ).expect(200);
      const list = adminUserListSchema.parse(byName.body);
      expect(list.users.map((u) => u.id)).toEqual([target.id]);
      expect(list.users[0]).toMatchObject({
        username: target.username,
        role: 'USER',
        email: target.email,
        emailVerified: false,
        signIn: ['PASSWORD'],
        bannedAt: null,
        mutedUntil: null,
      });

      const byEmail = await call(
        'get',
        `/admin/users?q=${encodeURIComponent(target.email)}`,
        admin.cookie,
      ).expect(200);
      expect(adminUserListSchema.parse(byEmail.body).users.map((u) => u.id)).toEqual([target.id]);
    });

    test('treats % and _ as plain characters', async () => {
      const admin = await person('ADMIN');
      const res = await call('get', '/admin/users?q=%25%25_', admin.cookie).expect(200);
      expect(adminUserListSchema.parse(res.body).users).toEqual([]);
    });

    test('filters by role and status, and pages newest first', async () => {
      const admin = await person('ADMIN');
      const reviewers = [await person('REVIEWER'), await person('REVIEWER')];

      const res = await call('get', '/admin/users?role=REVIEWER', admin.cookie).expect(200);
      const ids = adminUserListSchema.parse(res.body).users.map((u) => u.id);
      expect(ids.indexOf(reviewers[1]!.id)).toBeLessThan(ids.indexOf(reviewers[0]!.id));

      const banned = await person();
      await changeUser(db, admin.id, banned.id, { banned: true, reason: 'Spam' });
      const bannedList = await call('get', '/admin/users?status=banned', admin.cookie).expect(200);
      const bannedIds = adminUserListSchema.parse(bannedList.body).users.map((u) => u.id);
      expect(bannedIds).toContain(banned.id);
      expect(bannedIds).not.toContain(admin.id);
    });

    test('pages with a cursor', async () => {
      const admin = await person('ADMIN');
      for (let i = 0; i < 26; i++) await person();
      const first = adminUserListSchema.parse(
        (await call('get', '/admin/users', admin.cookie).expect(200)).body,
      );
      expect(first.users).toHaveLength(25);
      expect(first.nextCursor).toBe(first.users.at(-1)?.id);

      const second = adminUserListSchema.parse(
        (await call('get', `/admin/users?before=${first.nextCursor}`, admin.cookie).expect(200))
          .body,
      );
      expect(second.users.length).toBeGreaterThan(0);
      const firstIds = new Set(first.users.map((u) => u.id));
      expect(second.users.some((u) => firstIds.has(u.id))).toBe(false);
    });

    test('refuses unknown filters', async () => {
      const admin = await person('ADMIN');
      const res = await call('get', '/admin/users?role=OWNER', admin.cookie).expect(400);
      expect(errorCode(res)).toBe('VALIDATION_FAILED');
    });

    test('an unknown or malformed ID is 404', async () => {
      const admin = await person('ADMIN');
      await call('get', `/admin/users/${randomUUID()}`, admin.cookie).expect(404);
      await call('get', '/admin/users/not-an-id', admin.cookie).expect(404);
    });
  });

  describe('PATCH /admin/users/:id', () => {
    test('a ban ends their sessions at once and is logged with who, what, when and why (AC-ADMIN-2.1, AC-ADMIN-5.1)', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      await call('get', '/auth/me', target.cookie).expect(200);

      const res = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ banned: true, reason: 'Posted spam in chat' })
        .expect(200);
      expect(adminUserSchema.parse(res.body).bannedAt).not.toBeNull();

      // Their next request is signed out.
      const next = await call('get', '/auth/me', target.cookie).expect(401);
      expect(errorCode(next)).toBe('NOT_SIGNED_IN');
      expect(await db.select().from(sessions).where(eq(sessions.userId, target.id))).toEqual([]);

      // And they can't sign in again.
      const login = await call('post', '/auth/login')
        .send({ email: target.email, password })
        .expect(403);
      expect(errorCode(login)).toBe('NOT_ALLOWED');

      const [entry] = await auditFor(target.id);
      expect(entry).toMatchObject({
        actorId: admin.id,
        action: 'user.ban',
        targetType: 'user',
        reason: 'Posted spam in chat',
      });
      expect(Date.now() - entry!.createdAt.getTime()).toBeLessThan(60_000);
    });

    test('unbanning lets them sign in again', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      await changeUser(db, admin.id, target.id, { banned: true, reason: 'Spam' });

      await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ banned: false, reason: 'Appeal accepted' })
        .expect(200);
      await call('post', '/auth/login').send({ email: target.email, password }).expect(200);
      expect((await auditFor(target.id)).map((e) => e.action)).toEqual(['user.ban', 'user.unban']);
    });

    test('changes a role and logs the old and new role', async () => {
      const admin = await person('ADMIN');
      const target = await person();

      const res = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ role: 'REVIEWER', reason: 'Joined the question team' })
        .expect(200);
      expect(adminUserSchema.parse(res.body).role).toBe('REVIEWER');
      const [entry] = await auditFor(target.id);
      expect(entry).toMatchObject({
        action: 'user.role',
        details: { from: 'USER', to: 'REVIEWER' },
      });
    });

    test('the only admin cannot step down (AC-ADMIN-2.2)', async () => {
      const admin = await person('ADMIN');
      // Make this the only admin left.
      await db.update(users).set({ role: 'USER' }).where(eq(users.role, 'ADMIN'));
      await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, admin.id));

      const res = await call('patch', `/admin/users/${admin.id}`, admin.cookie)
        .send({ role: 'USER', reason: 'Leaving' })
        .expect(403);
      expect(errorCode(res)).toBe('NOT_ALLOWED');
      const [row] = await db.select().from(users).where(eq(users.id, admin.id));
      expect(row?.role).toBe('ADMIN');
      expect(await auditFor(admin.id)).toEqual([]);

      // With a second admin, stepping down works.
      const second = await person();
      await connectGoogle(second.id);
      await changeUser(db, admin.id, second.id, { role: 'ADMIN', reason: 'Second admin' });
      await call('patch', `/admin/users/${admin.id}`, admin.cookie)
        .send({ role: 'USER', reason: 'Leaving' })
        .expect(200);
    });

    test('a new admin must have Google or GitHub, and signs in again', async () => {
      const admin = await person('ADMIN');
      const target = await person();

      const refused = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ role: 'ADMIN', reason: 'Ops' })
        .expect(403);
      expect(errorCode(refused)).toBe('NOT_ALLOWED');

      await connectGoogle(target.id);
      await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ role: 'ADMIN', reason: 'Ops' })
        .expect(200);
      // Their password session ended; they come back with Google.
      await call('get', '/auth/me', target.cookie).expect(401);
    });

    test('refuses banning yourself or another admin', async () => {
      const admin = await person('ADMIN');
      const self = await call('patch', `/admin/users/${admin.id}`, admin.cookie)
        .send({ banned: true, reason: 'Oops' })
        .expect(403);
      expect(errorCode(self)).toBe('NOT_ALLOWED');

      const other = await person('ADMIN');
      const res = await call('patch', `/admin/users/${other.id}`, admin.cookie)
        .send({ banned: true, reason: 'Oops' })
        .expect(403);
      expect(errorBodySchema.parse(res.body).error.message).toMatch(/admin role/);
    });

    test('mutes until a future time, and unmutes', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      const until = new Date(Date.now() + 24 * 3600_000).toISOString();

      const res = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ mutedUntil: until, reason: 'Rude in chat' })
        .expect(200);
      expect(adminUserSchema.parse(res.body).mutedUntil).toBe(until);

      const past = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ mutedUntil: new Date(Date.now() - 1000).toISOString(), reason: 'x x x' })
        .expect(400);
      expect(errorBodySchema.parse(past.body).error.fields).toEqual({
        mutedUntil: 'Pick a time in the future.',
      });

      await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ mutedUntil: null, reason: 'Served' })
        .expect(200);
      const actions = (await auditFor(target.id)).map((e) => [e.action, e.details]);
      expect(actions).toEqual([
        ['user.mute', { until }],
        ['user.unmute', null],
      ]);
    });

    test('needs a reason and at least one change', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      const noReason = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ banned: true })
        .expect(400);
      expect(errorBodySchema.parse(noReason.body).error.fields).toEqual({
        reason: 'Say why, for the audit log.',
      });

      const nothing = await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ reason: 'Nothing at all' })
        .expect(400);
      expect(errorBodySchema.parse(nothing.body).error.fields).toEqual({
        role: 'Change the role, the ban or the mute.',
      });
    });

    test('a change to the same value is not logged', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ role: 'USER', banned: false, reason: 'No-op' })
        .expect(200);
      expect(await auditFor(target.id)).toEqual([]);
    });

    test('deleted people are 404', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, target.id));
      await call('patch', `/admin/users/${target.id}`, admin.cookie)
        .send({ banned: true, reason: 'Spam' })
        .expect(404);
    });

    test('two admins demoting each other at once leave one admin', async () => {
      // Only these two are admins.
      await db.update(users).set({ role: 'USER' }).where(eq(users.role, 'ADMIN'));
      const a = await person('ADMIN');
      const b = await person('ADMIN');
      const results = await Promise.all([
        call('patch', `/admin/users/${b.id}`, a.cookie).send({ role: 'USER', reason: 'Race' }),
        call('patch', `/admin/users/${a.id}`, b.cookie).send({ role: 'USER', reason: 'Race' }),
      ]);
      const statuses = results.map((r) => r.status).sort();
      // The changes take turns, so the second one is refused: either its admin
      // was just demoted, or it would remove the last admin.
      expect(statuses).toEqual([200, 403]);
      const admins = await db.select().from(users).where(eq(users.role, 'ADMIN'));
      expect(admins).toHaveLength(1);
    });
  });

  describe('GET /admin/audit-log', () => {
    test('lists entries newest first with actor and target names, and filters', async () => {
      const admin = await person('ADMIN');
      const target = await person();
      await changeUser(db, admin.id, target.id, { role: 'REVIEWER', reason: 'Helper' });
      await changeUser(db, admin.id, target.id, { banned: true, reason: 'Spam' });
      await changeUser(db, null, target.id, { banned: false, reason: 'From the server' });

      const res = await call('get', `/admin/audit-log?targetId=${target.id}`, admin.cookie).expect(
        200,
      );
      const { entries } = auditLogSchema.parse(res.body);
      expect(entries.map((e) => e.action)).toEqual(['user.unban', 'user.ban', 'user.role']);
      expect(entries[0]).toMatchObject({ actor: null, targetName: target.username });
      expect(entries[1]).toMatchObject({
        actor: { id: admin.id, username: admin.username },
        targetType: 'user',
        targetId: target.id,
        reason: 'Spam',
      });

      const byAction = await call(
        'get',
        `/admin/audit-log?actorId=${admin.id}&action=user.role`,
        admin.cookie,
      ).expect(200);
      expect(auditLogSchema.parse(byAction.body).entries.map((e) => e.targetId)).toEqual([
        target.id,
      ]);
    });
  });
});
