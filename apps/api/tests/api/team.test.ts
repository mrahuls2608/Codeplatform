import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { userSchema } from '../../src/contracts/auth.js';
import {
  memberAcceptedSchema,
  teamSchema,
  workspaceSchema,
} from '../../src/contracts/workspaces.js';
import { userEmails } from '../../src/db/schema/index.js';
import type { Email } from '../../src/email/mailer.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

describe('company team (ACC-3)', () => {
  const { app, database, mailer } = useTestApp({ ownDatabase: true });
  const { db } = database;
  let ip = 0;

  function call(method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie?: string) {
    const agent = request(app);
    const req = agent[method](`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', `198.51.100.${(++ip % 250) + 1}`);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  async function person(email = `p${randomUUID().slice(0, 8)}@example.org`, verified = true) {
    const res = await call('post', '/auth/register')
      .send({ username: `t${randomUUID().slice(0, 8)}`, email, password: 'violet-tram-harbour-42' })
      .expect(201);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] as unknown as string[])
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0]!;
    const { id, username } = userSchema.parse(res.body);
    if (verified)
      await db.update(userEmails).set({ verifiedAt: new Date() }).where(eq(userEmails.userId, id));
    return { id, username, email, cookie };
  }

  async function company(type: 'COMPANY' | 'CONTEST' = 'COMPANY') {
    const owner = await person(`hr@acme${randomUUID().slice(0, 6)}.in`);
    const ws = workspaceSchema.parse(
      (
        await call('post', '/workspaces', owner.cookie)
          .send({ type, name: 'Acme', email: owner.email })
          .expect(201)
      ).body,
    );
    return { owner, id: ws.id };
  }

  async function tokenFor(to: string) {
    for (let i = 0; i < 50; i++) {
      const found: Email | undefined = mailer.sent.findLast(
        (e) => e.to === to && e.subject.startsWith('Join '),
      );
      if (found) return /token=([\w-]+)/.exec(found.text)![1]!;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No invite to ${to}`);
  }

  async function join(id: string, owner: { cookie: string }, role: 'RECRUITER' | 'VIEWER') {
    const who = await person();
    await call('post', `/workspaces/${id}/members`, owner.cookie)
      .send({ email: who.email, role })
      .expect(201);
    const accepted = memberAcceptedSchema.parse(
      (
        await call('post', '/member-invites/accept', who.cookie)
          .send({ token: await tokenFor(who.email) })
          .expect(200)
      ).body,
    );
    expect(accepted).toMatchObject({ workspaceId: id, workspaceName: 'Acme', role });
    return who;
  }

  test('the owner invites; the invited, verified email joins with that role', async () => {
    const { owner, id } = await company();
    const invited = await person();
    const res = await call('post', `/workspaces/${id}/members`, owner.cookie)
      .send({ email: invited.email.toUpperCase(), role: 'RECRUITER' })
      .expect(201);
    expect(teamSchema.parse(res.body).invites).toMatchObject([
      { email: invited.email, role: 'RECRUITER' },
    ]);
    const token = await tokenFor(invited.email);

    // Someone else signed in can't use the link.
    const other = await person();
    expect(
      errorCode(
        await call('post', '/member-invites/accept', other.cookie).send({ token }).expect(403),
      ),
    ).toBe('NOT_ALLOWED');

    await call('post', '/member-invites/accept', invited.cookie).send({ token }).expect(200);
    await call('post', '/member-invites/accept', invited.cookie).send({ token }).expect(400);
    const after = teamSchema.parse(
      (await call('get', `/workspaces/${id}/members`, invited.cookie).expect(200)).body,
    );
    expect(after.invites).toEqual([]);
    expect(after.members.map((m) => [m.username, m.role])).toEqual([
      [expect.any(String), 'OWNER'],
      [invited.username, 'RECRUITER'],
    ]);
    // Inviting them again is refused.
    expect(
      errorCode(
        await call('post', `/workspaces/${id}/members`, owner.cookie)
          .send({ email: invited.email, role: 'VIEWER' })
          .expect(400),
      ),
    ).toBe('VALIDATION_FAILED');
  });

  test('AC-ACC-3.1: a Viewer can look but not change tests or the team', async () => {
    const { owner, id } = await company();
    const viewer = await join(id, owner, 'VIEWER');
    await call('get', `/workspaces/${id}/events`, viewer.cookie).expect(200);
    expect(
      errorCode(
        await call('post', `/workspaces/${id}/events`, viewer.cookie)
          .send({
            title: 'Backend hiring',
            startsAt: new Date(Date.now() + 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 86_400_000).toISOString(),
          })
          .expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    expect(
      errorCode(
        await call('post', `/workspaces/${id}/members`, viewer.cookie)
          .send({ email: 'x@example.org', role: 'VIEWER' })
          .expect(403),
      ),
    ).toBe('NOT_ALLOWED');

    // A recruiter edits tests, but only the owner manages the team.
    const recruiter = await join(id, owner, 'RECRUITER');
    expect(
      errorCode(
        await call('patch', `/workspaces/${id}/members/${viewer.id}`, recruiter.cookie)
          .send({ role: 'RECRUITER' })
          .expect(403),
      ),
    ).toBe('NOT_ALLOWED');
    const changed = teamSchema.parse(
      (
        await call('patch', `/workspaces/${id}/members/${viewer.id}`, owner.cookie)
          .send({ role: 'RECRUITER' })
          .expect(200)
      ).body,
    );
    expect(changed.members.find((m) => m.userId === viewer.id)?.role).toBe('RECRUITER');
  });

  test('AC-ACC-3.2: a removed member is refused on their next request', async () => {
    const { owner, id } = await company();
    const member = await join(id, owner, 'RECRUITER');
    await call('get', `/workspaces/${id}`, member.cookie).expect(200);
    await call('delete', `/workspaces/${id}/members/${member.id}`, owner.cookie).expect(204);
    await call('get', `/workspaces/${id}`, member.cookie).expect(404);
    await call('get', `/workspaces/${id}/events`, member.cookie).expect(404);
    await call('delete', `/workspaces/${id}/members/${member.id}`, owner.cookie).expect(404);
  });

  test('invites can be withdrawn; contest accounts have no team', async () => {
    const { owner, id } = await company();
    const team = teamSchema.parse(
      (
        await call('post', `/workspaces/${id}/members`, owner.cookie)
          .send({ email: 'later@example.org', role: 'VIEWER' })
          .expect(201)
      ).body,
    );
    const token = await tokenFor('later@example.org');
    await call(
      'delete',
      `/workspaces/${id}/member-invites/${team.invites[0]!.id}`,
      owner.cookie,
    ).expect(204);
    const late = await person('later@example.org');
    await call('post', '/member-invites/accept', late.cookie).send({ token }).expect(400);

    const club = await company('CONTEST');
    expect(
      errorCode(await call('get', `/workspaces/${club.id}/members`, club.owner.cookie).expect(403)),
    ).toBe('NOT_ALLOWED');
  });
});
