import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { meSchema, userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { adminWorkspaceListSchema, workspaceSchema } from '../../src/contracts/workspaces.js';
import { auditLog, userEmails, users, workspaceMembers } from '../../src/db/schema/index.js';
import { mainDomain } from '../../src/modules/workspaces/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';

describe('mainDomain', () => {
  test.each([
    ['a@acme.in', 'acme.in'],
    ['a@tech.acme.in', 'acme.in'],
    ['a@mail.cs.iitb.ac.in', 'iitb.ac.in'],
    ['a@Gmail.com', 'gmail.com'],
    ['a@localhost', null],
  ])('%s → %s', (email, domain) => {
    expect(mainDomain(email)).toBe(domain);
  });
});

describe('contest and company accounts (ACC-1, ACC-2, ACC-4, ACC-5)', () => {
  // Its own database: domains must be unregistered at the start.
  const { app, database } = useTestApp({ ownDatabase: true });
  const { db } = database;

  let ipCounter = 0;
  const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

  function call(method: 'get' | 'patch' | 'post' | 'delete', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  /** A person whose only email is verified. */
  async function person(email?: string, role: 'USER' | 'ADMIN' = 'USER') {
    const tag = randomUUID().slice(0, 8);
    const address = email ?? `w${tag}@example.com`;
    const res = await call('post', '/auth/register')
      .send({ username: `w${tag}`, email: address, password })
      .expect(201);
    const header = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
    const cookie = header.find((h) => h.startsWith('__Host-session='))!.split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    if (role !== 'USER') await db.update(users).set({ role }).where(eq(users.id, id));
    return { id, cookie, email: address, username: `w${tag}` };
  }

  const register = (
    who: { cookie: string; email: string },
    type: 'CONTEST' | 'COMPANY',
    name = 'Acme',
  ) => call('post', '/workspaces', who.cookie).send({ type, name, email: who.email });

  const domain = () => `d${randomUUID().slice(0, 8)}.in`;

  test('AC-ACC-1.1: a work email opens an active company account with 3 free tests', async () => {
    const owner = await person(`hr@${domain()}`);
    const res = await register(owner, 'COMPANY').expect(201);
    const ws = workspaceSchema.parse(res.body);
    expect(ws).toMatchObject({
      type: 'COMPANY',
      status: 'ACTIVE',
      role: 'OWNER',
      freeEventsLeft: 3,
    });
  });

  test('AC-ACC-1.2: a Gmail address cannot open a company account', async () => {
    const owner = await person(`x${randomUUID().slice(0, 6)}@gmail.com`);
    const res = await register(owner, 'COMPANY').expect(409);
    expect(errorCode(res)).toBe('WORK_EMAIL_REQUIRED');
  });

  test('AC-ACC-1.3: a Gmail club waits for an admin, who approves it', async () => {
    const owner = await person(`x${randomUUID().slice(0, 6)}@gmail.com`);
    const ws = workspaceSchema.parse(
      (await register(owner, 'CONTEST', 'Code club').expect(201)).body,
    );
    expect(ws).toMatchObject({ status: 'PENDING', domain: null });

    const admin = await person(undefined, 'ADMIN');
    const list = adminWorkspaceListSchema.parse(
      (await call('get', '/admin/workspaces?status=PENDING', admin.cookie).expect(200)).body,
    );
    const row = list.workspaces.find((w) => w.id === ws.id)!;
    expect(row).toMatchObject({ ownerUsername: owner.username, ownerEmail: owner.email });

    await call('patch', `/admin/workspaces/${ws.id}`, admin.cookie)
      .send({ status: 'ACTIVE' })
      .expect(400);
    await call('patch', `/admin/workspaces/${ws.id}`, admin.cookie)
      .send({ status: 'ACTIVE', reason: 'Checked the club page' })
      .expect(200);
    const after = await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200);
    expect(workspaceSchema.parse(after.body).status).toBe('ACTIVE');
    const entries = await db.select().from(auditLog).where(eq(auditLog.targetId, ws.id));
    expect(entries).toMatchObject([
      { action: 'workspace.update', actorId: admin.id, details: { status: ['PENDING', 'ACTIVE'] } },
    ]);
  });

  test('AC-ACC-2.1: /auth/me lists each account to switch to', async () => {
    const d = domain();
    const owner = await person(`lead@${d}`);
    const contest = workspaceSchema.parse(
      (await register(owner, 'CONTEST', 'Zed club').expect(201)).body,
    );
    const company = workspaceSchema.parse(
      (await register(owner, 'COMPANY', 'Acme').expect(201)).body,
    );
    const me = meSchema.parse((await call('get', '/auth/me', owner.cookie).expect(200)).body);
    expect(me.workspaces).toEqual([
      { id: company.id, type: 'COMPANY', name: 'Acme', role: 'OWNER' },
      { id: contest.id, type: 'CONTEST', name: 'Zed club', role: 'OWNER' },
    ]);
  });

  test('AC-ACC-5.1: a sub-domain of a registered domain is refused without naming the owner', async () => {
    const d = domain();
    const first = await person(`a@${d}`);
    await register(first, 'COMPANY').expect(201);
    const second = await person(`b@tech.${d}`);
    const res = await register(second, 'COMPANY').expect(409);
    expect(errorCode(res)).toBe('ORGANIZATION_REGISTERED');
    expect(JSON.stringify(res.body)).not.toContain(first.email);
  });

  test('AC-ACC-5.2: two people from one domain at the same moment, exactly one wins', async () => {
    const d = domain();
    const a = await person(`a@${d}`);
    const b = await person(`b@${d}`);
    const results = await Promise.all([register(a, 'CONTEST'), register(b, 'CONTEST')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('AC-ACC-5.3: a domain with a company account can open a contest account', async () => {
    const d = domain();
    await register(await person(`a@${d}`), 'COMPANY').expect(201);
    await register(await person(`b@${d}`), 'CONTEST').expect(201);
  });

  test('AC-ACC-5.4: a closed account keeps its domain; an admin can reopen it', async () => {
    const d = domain();
    const owner = await person(`a@${d}`);
    const ws = workspaceSchema.parse((await register(owner, 'COMPANY').expect(201)).body);
    await call('post', `/workspaces/${ws.id}/close`, owner.cookie).expect(204);
    await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(404);

    expect(errorCode(await register(await person(`b@${d}`), 'COMPANY').expect(409))).toBe(
      'ORGANIZATION_REGISTERED',
    );

    const admin = await person(undefined, 'ADMIN');
    await call('patch', `/admin/workspaces/${ws.id}`, admin.cookie)
      .send({ status: 'ACTIVE', reason: 'Owner asked' })
      .expect(200);
    await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200);
  });

  test('an admin can let a second account share a domain', async () => {
    const d = domain();
    const ws = workspaceSchema.parse(
      (await register(await person(`a@${d}`), 'CONTEST').expect(201)).body,
    );
    const admin = await person(undefined, 'ADMIN');
    await call('patch', `/admin/workspaces/${ws.id}`, admin.cookie)
      .send({ domainException: true, reason: 'Two separate clubs' })
      .expect(200);
    await register(await person(`b@${d}`), 'CONTEST').expect(201);
  });

  test('one open account of each type per owner', async () => {
    const owner = await person(`a@${domain()}`);
    await register(owner, 'CONTEST').expect(201);
    const res = await register(owner, 'CONTEST').expect(403);
    expect(errorCode(res)).toBe('NOT_ALLOWED');
  });

  test('the email must be yours and verified', async () => {
    const owner = await person(`a@${domain()}`);
    const res = await call('post', '/workspaces', owner.cookie)
      .send({ type: 'CONTEST', name: 'Acme', email: `someone@${domain()}` })
      .expect(400);
    expect(errorBodySchema.parse(res.body).error.fields?.email).toBeDefined();
  });

  test("another organization's account is a 404; members can read but not change", async () => {
    const owner = await person(`a@${domain()}`);
    const ws = workspaceSchema.parse((await register(owner, 'COMPANY').expect(201)).body);
    const stranger = await person();
    await call('get', `/workspaces/${ws.id}`, stranger.cookie).expect(404);
    await call('patch', `/workspaces/${ws.id}`, stranger.cookie).send({ name: 'Mine' }).expect(404);

    const viewer = await person();
    await db
      .insert(workspaceMembers)
      .values({ workspaceId: ws.id, userId: viewer.id, role: 'VIEWER' });
    const seen = await call('get', `/workspaces/${ws.id}`, viewer.cookie).expect(200);
    expect(workspaceSchema.parse(seen.body).role).toBe('VIEWER');
    await call('patch', `/workspaces/${ws.id}`, viewer.cookie).send({ name: 'Mine' }).expect(403);
    await call('post', `/workspaces/${ws.id}/close`, viewer.cookie).expect(403);

    const renamed = await call('patch', `/workspaces/${ws.id}`, owner.cookie)
      .send({ name: 'Acme Labs', website: 'https://acme.example' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Acme Labs', website: 'https://acme.example' });
  });

  test('AC-AUTH-6.2: an owner cannot delete their account until the workspace is closed', async () => {
    const owner = await person(`a@${domain()}`);
    const ws = workspaceSchema.parse((await register(owner, 'CONTEST').expect(201)).body);
    const body = { password, confirmUsername: owner.username };
    expect(errorCode(await call('delete', '/users/me', owner.cookie).send(body).expect(409))).toBe(
      'OWNS_WORKSPACE',
    );
    await call('post', `/workspaces/${ws.id}/close`, owner.cookie).expect(204);
    await call('delete', '/users/me', owner.cookie).send(body).expect(204);
  });

  test('an unverified email cannot register an account', async () => {
    const tag = randomUUID().slice(0, 8);
    const res = await call('post', '/auth/register')
      .send({ username: `u${tag}`, email: `u${tag}@${domain()}`, password })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const out = await call('post', '/workspaces', cookie)
      .send({ type: 'CONTEST', name: 'Acme', email: `u${tag}@x.in` })
      .expect(403);
    expect(errorCode(out)).toBe('EMAIL_NOT_VERIFIED');
  });
});
