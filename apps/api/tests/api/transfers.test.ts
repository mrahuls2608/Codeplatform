import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test, vi } from 'vitest';
import { meSchema, userSchema } from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import {
  adminTransferListSchema,
  transferSchema,
  workspaceSchema,
} from '../../src/contracts/workspaces.js';
import { ownershipTransfers, userEmails, users, workspaces } from '../../src/db/schema/index.js';
import type { Email } from '../../src/email/mailer.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';

describe('ownership transfers (ACC-6)', () => {
  const { app, database, mailer } = useTestApp({ ownDatabase: true });
  const { db } = database;

  let ipCounter = 0;
  const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

  function call(method: 'get' | 'post' | 'delete', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req;
  }

  async function person(email: string, role: 'USER' | 'ADMIN' = 'USER') {
    const tag = randomUUID().slice(0, 8);
    const res = await call('post', '/auth/register')
      .send({ username: `t${tag}`, email, password })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id } = userSchema.parse(res.body);
    await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    if (role !== 'USER') await db.update(users).set({ role }).where(eq(users.id, id));
    return { id, cookie, email };
  }

  /** Waits for the newest email to `to` matching the subject; returns its token. */
  async function tokenIn(to: string, subject: RegExp): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const found: Email | undefined = mailer.sent.findLast(
        (e) => e.to === to && subject.test(e.subject),
      );
      if (found) return /token=([\w-]+)/.exec(found.text)![1]!;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No email to ${to} matching ${String(subject)}`);
  }

  async function setUp() {
    const domain = `t${randomUUID().slice(0, 8)}.in`;
    const owner = await person(`owner@${domain}`);
    const next = await person(`next@${domain}`);
    const admin = await person(`admin${randomUUID().slice(0, 6)}@example.com`, 'ADMIN');
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type: 'COMPANY', name: 'Acme', email: owner.email })
          .expect(201)
      ).body,
    );
    return { domain, owner, next, admin, ws };
  }

  const start = (cookie: string, wsId: string, toEmail: string) =>
    call('post', `/workspaces/${wsId}/transfer`, cookie).send({ toEmail, password });

  const decide = (cookie: string, id: string, approve: boolean) =>
    call('post', `/admin/transfers/${id}/decision`, cookie).send({ approve, reason: 'Checked' });

  test('all three steps then approval move the account; the old owner loses access (AC-ACC-6.2)', async () => {
    const { owner, next, admin, ws } = await setUp();
    const t = transferSchema.parse((await start(owner.cookie, ws.id, next.email).expect(201)).body);
    expect(t).toMatchObject({ ownerConfirmed: false, accepted: false, status: 'OPEN' });

    const shown = workspaceSchema.parse(
      (await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200)).body,
    );
    expect(shown.transfer?.toEmail).toBe(next.email);

    const confirm = await tokenIn(owner.email, /Confirm handing over/);
    await call('post', '/transfers/confirm').send({ token: confirm }).expect(200);
    await call('post', '/transfers/confirm').send({ token: confirm }).expect(400);

    const accept = await tokenIn(next.email, /invited to own/);
    // Someone else can't accept with the link.
    const stranger = await person(`s${randomUUID().slice(0, 6)}@example.com`);
    expect(
      errorCode(
        await call('post', '/transfers/accept', stranger.cookie)
          .send({ token: accept })
          .expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    await call('post', '/transfers/accept', next.cookie).send({ token: accept }).expect(200);

    const list = adminTransferListSchema.parse(
      (await call('get', '/admin/transfers', admin.cookie).expect(200)).body,
    );
    expect(list.transfers.find((x) => x.id === t.id)).toMatchObject({
      ownerConfirmed: true,
      accepted: true,
    });
    await decide(admin.cookie, t.id, true).expect(200);

    await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(404);
    const now = workspaceSchema.parse(
      (await call('get', `/workspaces/${ws.id}`, next.cookie).expect(200)).body,
    );
    expect(now).toMatchObject({ role: 'OWNER', freeEventsLeft: 3, transfer: null });
    const me = meSchema.parse((await call('get', '/auth/me', next.cookie).expect(200)).body);
    expect(me.workspaces.map((w) => w.id)).toContain(ws.id);
    await vi.waitFor(() => {
      expect(
        mailer.sent.some((e) => e.to === owner.email && e.subject.includes('has a new owner')),
      ).toBe(true);
    });

    expect(errorCode(await decide(admin.cookie, t.id, true).expect(409))).toBe('ALREADY_DECIDED');
  });

  test.each([
    ['owner confirmation', { confirm: false, accept: true }],
    ['acceptance', { confirm: true, accept: false }],
  ])('without %s it cannot be approved (AC-ACC-6.1)', async (_, steps) => {
    const { owner, next, admin, ws } = await setUp();
    const t = transferSchema.parse((await start(owner.cookie, ws.id, next.email).expect(201)).body);
    if (steps.confirm) {
      await call('post', '/transfers/confirm')
        .send({ token: await tokenIn(owner.email, /Confirm handing over/) })
        .expect(200);
    }
    if (steps.accept) {
      // Acceptance needs the link, which only comes after confirmation; fake the step.
      await db
        .update(ownershipTransfers)
        .set({ acceptedAt: new Date(), toUserId: next.id })
        .where(eq(ownershipTransfers.id, t.id));
    }
    expect(errorCode(await decide(admin.cookie, t.id, true).expect(403))).toBe('NOT_ALLOWED');
    const [row] = await db.select().from(workspaces).where(eq(workspaces.id, ws.id));
    expect(row!.ownerId).toBe(owner.id);
  });

  test('a rejected transfer leaves the owner in place (AC-ACC-6.1)', async () => {
    const { owner, next, admin, ws } = await setUp();
    const t = transferSchema.parse((await start(owner.cookie, ws.id, next.email).expect(201)).body);
    await decide(admin.cookie, t.id, false).expect(200);
    await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200);
  });

  test('AC-ACC-6.3: the new owner must be on the same domain', async () => {
    const { owner, ws } = await setUp();
    const res = await start(owner.cookie, ws.id, 'someone@elsewhere.in').expect(400);
    expect(errorBodySchema.parse(res.body).error.fields?.toEmail).toMatch(/Use an email at/);
  });

  test('one open transfer at a time; the owner can cancel it', async () => {
    const { owner, domain, ws } = await setUp();
    await start(owner.cookie, ws.id, `a@${domain}`).expect(201);
    expect(errorCode(await start(owner.cookie, ws.id, `b@${domain}`).expect(409))).toBe(
      'TRANSFER_OPEN',
    );
    await call('delete', `/workspaces/${ws.id}/transfer`, owner.cookie).expect(204);
    await start(owner.cookie, ws.id, `b@${domain}`).expect(201);
  });

  test('starting needs the password', async () => {
    const { owner, domain, ws } = await setUp();
    await call('post', `/workspaces/${ws.id}/transfer`, owner.cookie)
      .send({ toEmail: `a@${domain}`, password: 'wrong-password-123' })
      .expect(400);
  });

  test('only the owner can start one', async () => {
    const { next, domain, ws } = await setUp();
    await start(next.cookie, ws.id, `a@${domain}`).expect(404);
  });

  test('AC-ACC-6.4: an admin-started transfer waits 7 days, and the registered email can object', async () => {
    const { owner, next, admin, ws } = await setUp();
    const t = transferSchema.parse(
      (
        await call('post', '/admin/transfers', admin.cookie)
          .send({ workspaceId: ws.id, toEmail: next.email, reason: 'Owner left; proof by letter' })
          .expect(201)
      ).body,
    );
    expect(t.startedByAdmin).toBe(true);
    await call('post', '/transfers/accept', next.cookie)
      .send({ token: await tokenIn(next.email, /invited to own/) })
      .expect(200);
    const early = await decide(admin.cookie, t.id, true).expect(403);
    expect(errorBodySchema.parse(early.body).error.message).toMatch(/waiting period/);

    // After the wait it can be approved, unless the registered email objected.
    await db
      .update(ownershipTransfers)
      .set({ notBefore: new Date(Date.now() - 1000) })
      .where(eq(ownershipTransfers.id, t.id));
    const object = await tokenIn(owner.email, /being handed to a new owner/);
    await call('post', '/transfers/object').send({ token: object }).expect(204);
    expect(errorCode(await decide(admin.cookie, t.id, true).expect(409))).toBe('ALREADY_DECIDED');
    await call('get', `/workspaces/${ws.id}`, owner.cookie).expect(200);
  });

  test('an expired transfer cannot be confirmed or approved', async () => {
    const { owner, next, admin, ws } = await setUp();
    const t = transferSchema.parse((await start(owner.cookie, ws.id, next.email).expect(201)).body);
    const confirm = await tokenIn(owner.email, /Confirm handing over/);
    await db
      .update(ownershipTransfers)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(ownershipTransfers.id, t.id));
    await call('post', '/transfers/confirm').send({ token: confirm }).expect(400);
    await decide(admin.cookie, t.id, true).expect(409);
  });
});
