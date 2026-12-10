import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  meSchema,
  oauthCompleteSchema,
  oauthProvidersSchema,
  oauthSignupSchema,
} from '../../src/contracts/auth.js';
import { errorBodySchema } from '../../src/contracts/errors.js';
import { oauthIdentities, oauthSignups, userEmails, users } from '../../src/db/schema/index.js';
import { createProviders, type OAuthProviders } from '../../src/modules/auth/index.js';
import { deleteOldOAuthSignups } from '../../src/modules/auth/oauth/oauth.service.js';
import {
  fakeClients,
  useFakeOAuth,
  type GitHubProfile,
  type GoogleProfile,
  type Tamper,
} from '../support/fake-oauth.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
type Key = 'google' | 'github';

describe('Google and GitHub sign-in', () => {
  const fake = useFakeOAuth();
  // Filled once the fake providers listen; the routes read it per request.
  const providers: OAuthProviders = {};
  beforeAll(() => {
    Object.assign(
      providers,
      createProviders(
        { google: fakeClients.google, github: fakeClients.github },
        { endpoints: fake.endpoints(), allowHttp: true },
      ),
    );
  });
  const { app, database } = useTestApp({ oauthProviders: providers });
  const { db } = database;

  let ipCounter = 0;
  const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;
  const tag = () => randomUUID().slice(0, 8);

  function cookiesOf(res: { headers: Record<string, unknown> }): Record<string, string> {
    const lines = ([] as string[]).concat((res.headers['set-cookie'] as string[]) ?? []);
    return Object.fromEntries(
      lines.map((line) => {
        const [pair = ''] = line.split(';');
        const at = pair.indexOf('=');
        return [pair.slice(0, at), pair.slice(at + 1)];
      }),
    );
  }
  const setCookieLine = (res: { headers: Record<string, unknown> }, name: string) =>
    ([] as string[])
      .concat((res.headers['set-cookie'] as string[]) ?? [])
      .find((l) => l.startsWith(`${name}=`));

  const location = (res: { headers: Record<string, unknown> }) => res.headers.location as string;

  async function start(key: string, returnTo?: string, ip = nextIp()) {
    const query = returnTo === undefined ? '' : `?returnTo=${encodeURIComponent(returnTo)}`;
    const res = await request(app)
      .get(`/api/v1/auth/oauth/${key}${query}`)
      .set('X-Forwarded-For', ip);
    return { res, flow: cookiesOf(res)['__Host-oauth'] ?? '' };
  }

  const callback = (path: string, flow?: string, ip = nextIp()) => {
    const req = request(app).get(path).set('X-Forwarded-For', ip);
    if (flow) req.set('Cookie', `__Host-oauth=${flow}`);
    return req;
  };

  /** The whole trip: our redirect, the person allows it, the provider sends them back. */
  async function trip(
    key: Key,
    profile: GoogleProfile | GitHubProfile,
    options: { returnTo?: string; tamper?: Tamper } = {},
  ) {
    const { res, flow } = await start(key, options.returnTo);
    expect(res.status).toBe(303);
    const back = fake.approve(location(res), profile, options.tamper);
    return { res: await callback(back, flow), back, flow };
  }

  const refusedWith = (
    res: { status: number; headers: Record<string, unknown> },
    error: string,
  ) => {
    expect(res.status).toBe(303);
    const url = new URL(location(res));
    expect(`${url.origin}${url.pathname}`).toBe(`${testOrigin}/signin`);
    expect(url.searchParams.get('error')).toBe(error);
    expect(cookiesOf(res)['__Host-session']).toBeUndefined();
  };

  const finish = (signup: string, username: string) =>
    request(app)
      .post('/api/v1/auth/oauth/complete')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp())
      .set('Cookie', `__Host-oauth-signup=${signup}`)
      .send({ username });

  const me = (session: string) =>
    request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `__Host-session=${session}`)
      .set('X-Forwarded-For', nextIp());

  /** A password account, optionally with its email verified. */
  async function passwordAccount(options: { verified: boolean; role?: 'ADMIN' }) {
    const t = tag();
    const person = { username: `p${t}`, email: `p${t}@example.com` };
    await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp())
      .send({ ...person, password })
      .expect(201);
    const [user] = await db.select().from(users).where(eq(users.username, person.username));
    if (options.verified) {
      await db
        .update(userEmails)
        .set({ verifiedAt: sql`now()` })
        .where(eq(userEmails.email, person.email));
    }
    if (options.role)
      await db.update(users).set({ role: options.role }).where(eq(users.id, user!.id));
    return { ...person, id: user!.id };
  }

  /** A brand-new Google person, finished with a username. Returns the session. */
  async function googleNewcomer(profile: GoogleProfile, username = `g${tag()}`) {
    const { res } = await trip('google', profile);
    const signup = cookiesOf(res)['__Host-oauth-signup']!;
    const done = await finish(signup, username).expect(201);
    return { username, session: cookiesOf(done)['__Host-session']! };
  }

  describe('providers', () => {
    test('lists the providers that have keys, in button order', async () => {
      const res = await request(app).get('/api/v1/auth/oauth/providers').expect(200);
      expect(oauthProvidersSchema.parse(res.body)).toEqual({
        providers: [
          { key: 'google', label: 'Google' },
          { key: 'github', label: 'GitHub' },
        ],
      });
    });
  });

  describe('starting', () => {
    test('Google: a PKCE request with state and nonce, and a short-lived cookie', async () => {
      const { res } = await start('google', '/questions/two-sum');
      expect(res.status).toBe(303);
      const url = new URL(location(res));
      expect(url.pathname).toBe('/google/authorize');
      const p = url.searchParams;
      expect(p.get('client_id')).toBe(fakeClients.google.clientId);
      expect(p.get('redirect_uri')).toBe(`${testOrigin}/api/v1/auth/oauth/google/callback`);
      expect(p.get('scope')).toBe('openid email profile');
      expect(p.get('code_challenge_method')).toBe('S256');
      expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(p.get('state')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
      expect(p.get('nonce')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
      // The secret half of PKCE never goes to the provider.
      expect(location(res)).not.toContain('code_verifier');

      const line = setCookieLine(res, '__Host-oauth') ?? '';
      expect(line).toMatch(/; Max-Age=600/);
      expect(line).toMatch(/; Path=\//);
      expect(line).toMatch(/; HttpOnly/);
      expect(line).toMatch(/; Secure/);
      expect(line).toMatch(/; SameSite=Lax/);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    test('GitHub: read-only scopes and PKCE', async () => {
      const { res } = await start('github');
      const p = new URL(location(res)).searchParams;
      expect(p.get('scope')).toBe('read:user user:email');
      expect(p.get('code_challenge_method')).toBe('S256');
      expect(p.get('redirect_uri')).toBe(`${testOrigin}/api/v1/auth/oauth/github/callback`);
    });

    test('an unknown provider goes back to sign-in', async () => {
      refusedWith((await start('twitter')).res, 'off');
    });

    test('too many starts from one address say so', async () => {
      const ip = '192.0.2.77';
      for (let i = 0; i < 30; i++)
        expect((await start('google', undefined, ip)).res.status).toBe(303);
      refusedWith((await start('google', undefined, ip)).res, 'too-many');
    });
  });

  describe('a new person (AC-AUTH-2.1)', () => {
    test('Google: chooses a username, and the Google email counts as verified', async () => {
      const t = tag();
      const email = `Ravi.${t}@Gmail.example`;
      const { res } = await trip(
        'google',
        { sub: `g-${t}`, email },
        { returnTo: '/questions?page=2' },
      );
      expect(res.status).toBe(303);
      expect(location(res)).toBe(`${testOrigin}/signup/finish`);
      expect(cookiesOf(res)['__Host-session']).toBeUndefined();
      expect(setCookieLine(res, '__Host-oauth-signup')).toMatch(
        /Max-Age=1800.*HttpOnly.*Secure.*SameSite=Lax/,
      );
      // The trip's cookie is spent.
      expect(setCookieLine(res, '__Host-oauth')).toMatch(/Expires=Thu, 01 Jan 1970/);

      const signup = cookiesOf(res)['__Host-oauth-signup']!;
      const pending = await request(app)
        .get('/api/v1/auth/oauth/signup')
        .set('Cookie', `__Host-oauth-signup=${signup}`)
        .expect(200);
      expect(oauthSignupSchema.parse(pending.body)).toEqual({
        provider: 'GOOGLE',
        email: email.toLowerCase(),
        suggestedUsername: `ravi${t}`,
      });

      const username = `r${t}`;
      const done = await finish(signup, username).expect(201);
      expect(oauthCompleteSchema.parse(done.body)).toMatchObject({
        user: { username, role: 'USER' },
        returnTo: '/questions?page=2',
      });
      expect(setCookieLine(done, '__Host-oauth-signup')).toMatch(/Expires=Thu, 01 Jan 1970/);

      const profile = meSchema.parse(
        (await me(cookiesOf(done)['__Host-session']!).expect(200)).body,
      );
      expect(profile.emails).toEqual([
        { email: email.toLowerCase(), isPrimary: true, verified: true },
      ]);

      // No password was set, so password sign-in can't be used.
      const [row] = await db.select().from(users).where(eq(users.username, username));
      expect(row?.passwordHash).toBeNull();

      // Finishing twice doesn't make a second account.
      expect(errorCode(await finish(signup, `s${t}`).expect(400))).toBe('BAD_TOKEN');
    });

    test('GitHub: uses the primary verified email and offers the login as username', async () => {
      const t = tag();
      const { res } = await trip('github', {
        id: Number.parseInt(t, 16),
        login: `octo-${t}`,
        emails: [
          { email: `old-${t}@example.com`, primary: false, verified: true },
          { email: `octo-${t}@example.com`, primary: true, verified: true },
        ],
      });
      expect(location(res)).toBe(`${testOrigin}/signup/finish`);
      const signup = cookiesOf(res)['__Host-oauth-signup']!;
      const pending = await request(app)
        .get('/api/v1/auth/oauth/signup')
        .set('Cookie', `__Host-oauth-signup=${signup}`);
      expect(pending.body).toEqual({
        provider: 'GITHUB',
        email: `octo-${t}@example.com`,
        suggestedUsername: `octo-${t}`,
      });
      await finish(signup, `o${t}`).expect(201);
    });

    test('a taken or reserved username can be changed and tried again', async () => {
      const taken = await passwordAccount({ verified: false });
      const t = tag();
      const { res } = await trip('google', { sub: `g-${t}`, email: `n${t}@example.com` });
      const signup = cookiesOf(res)['__Host-oauth-signup']!;

      const clash = await finish(signup, taken.username.toUpperCase()).expect(409);
      expect(errorCode(clash)).toBe('USERNAME_TAKEN');
      const reserved = await finish(signup, 'admin').expect(400);
      expect(errorBodySchema.parse(reserved.body).error.fields).toEqual({
        username: 'This username is reserved.',
      });

      await finish(signup, `n${t}`).expect(201);
    });

    test('a sign-up left for 30 minutes expires, and is cleaned up', async () => {
      const t = tag();
      const { res } = await trip('google', { sub: `g-${t}`, email: `x${t}@example.com` });
      const signup = cookiesOf(res)['__Host-oauth-signup']!;
      await db
        .update(oauthSignups)
        .set({ expiresAt: sql`now() - interval '1 second'` })
        .where(eq(oauthSignups.email, `x${t}@example.com`));

      expect(errorCode(await finish(signup, `x${t}`).expect(400))).toBe('BAD_TOKEN');
      const pending = await request(app)
        .get('/api/v1/auth/oauth/signup')
        .set('Cookie', `__Host-oauth-signup=${signup}`)
        .expect(400);
      expect(errorCode(pending)).toBe('BAD_TOKEN');

      expect(await deleteOldOAuthSignups(db)).toBeGreaterThanOrEqual(1);
      const left = await db
        .select()
        .from(oauthSignups)
        .where(eq(oauthSignups.email, `x${t}@example.com`));
      expect(left).toEqual([]);
    });

    test('finishing without the cookie is refused', async () => {
      const res = await request(app)
        .post('/api/v1/auth/oauth/complete')
        .set('Origin', testOrigin)
        .set('X-Forwarded-For', nextIp())
        .send({ username: `z${tag()}` })
        .expect(400);
      expect(errorCode(res)).toBe('BAD_TOKEN');
    });

    test('finishing from another site is refused', async () => {
      const res = await request(app)
        .post('/api/v1/auth/oauth/complete')
        .set('Origin', 'https://evil.example')
        .send({ username: `z${tag()}` })
        .expect(403);
      expect(errorCode(res)).toBe('BAD_ORIGIN');
    });
  });

  describe('coming back', () => {
    test('a connected person is signed in and returned to their page', async () => {
      const t = tag();
      const profile = { sub: `g-${t}`, email: `back${t}@example.com` };
      const first = await googleNewcomer(profile);

      const { res } = await trip('google', profile, { returnTo: '/contests/weekly-12' });
      expect(location(res)).toBe(`${testOrigin}/contests/weekly-12`);
      const session = cookiesOf(res)['__Host-session']!;
      expect(setCookieLine(res, '__Host-session')).toMatch(/HttpOnly.*Secure.*SameSite=Lax/);
      expect(meSchema.parse((await me(session).expect(200)).body).user.username).toBe(
        first.username,
      );
    });

    test('it is the provider ID that counts, even if the email changed there', async () => {
      const t = tag();
      const first = await googleNewcomer({ sub: `g-${t}`, email: `one${t}@example.com` });
      const { res } = await trip('google', { sub: `g-${t}`, email: `two${t}@example.com` });
      const session = cookiesOf(res)['__Host-session']!;
      expect(meSchema.parse((await me(session).expect(200)).body).user.username).toBe(
        first.username,
      );
    });

    test('returnTo must be a page on this site, and not a sign-in page', async () => {
      const t = tag();
      const profile = { sub: `g-${t}`, email: `rt${t}@example.com` };
      await googleNewcomer(profile);
      for (const returnTo of [
        'https://evil.example/x',
        '//evil.example',
        '/signin',
        '/signup/finish',
      ]) {
        const { res } = await trip('google', profile, { returnTo });
        expect(location(res)).toBe(`${testOrigin}/`);
      }
    });

    test('admins sign in this way (their password sign-in is off)', async () => {
      const admin = await passwordAccount({ verified: true, role: 'ADMIN' });
      const { res } = await trip('google', { sub: `g-${tag()}`, email: admin.email });
      const session = cookiesOf(res)['__Host-session']!;
      expect(meSchema.parse((await me(session).expect(200)).body).user.role).toBe('ADMIN');
    });

    test('a banned person is refused', async () => {
      const t = tag();
      const profile = { sub: `g-${t}`, email: `ban${t}@example.com` };
      const { username } = await googleNewcomer(profile);
      await db
        .update(users)
        .set({ bannedAt: sql`now()` })
        .where(eq(users.username, username));
      refusedWith((await trip('google', profile)).res, 'banned');
    });
  });

  describe('an email that is already on an account (AC-AUTH-2.2)', () => {
    test('verified on both sides: connects and signs in to that account, no second account', async () => {
      const person = await passwordAccount({ verified: true });

      const { res } = await trip(
        'github',
        {
          id: 900_000_000 + Math.floor(Math.random() * 1e8),
          login: 'someone-else',
          emails: [{ email: person.email, primary: true, verified: true }],
        },
        { returnTo: '/questions' },
      );
      expect(location(res)).toBe(`${testOrigin}/questions`);
      const session = cookiesOf(res)['__Host-session']!;
      expect(meSchema.parse((await me(session).expect(200)).body).user.username).toBe(
        person.username,
      );

      // No second account: the address still belongs to one person, and no sign-up waits.
      const owners = await db.select().from(userEmails).where(eq(userEmails.email, person.email));
      expect(owners.map((o) => o.userId)).toEqual([person.id]);
      const waiting = await db
        .select()
        .from(oauthSignups)
        .where(eq(oauthSignups.email, person.email));
      expect(waiting).toEqual([]);
      const links = await db
        .select()
        .from(oauthIdentities)
        .where(eq(oauthIdentities.userId, person.id));
      expect(links.map((l) => l.provider)).toEqual(['GITHUB']);

      // The password still works too.
      await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', testOrigin)
        .set('X-Forwarded-For', nextIp())
        .send({ email: person.email, password })
        .expect(200);
    });

    test('unverified here: refused, so nobody can take over an account by its address', async () => {
      const person = await passwordAccount({ verified: false });
      refusedWith(
        (await trip('google', { sub: `g-${tag()}`, email: person.email })).res,
        'email-in-use',
      );
      const links = await db
        .select()
        .from(oauthIdentities)
        .where(eq(oauthIdentities.userId, person.id));
      expect(links).toEqual([]);
    });

    test('a second Google account with the same email is refused', async () => {
      const t = tag();
      const email = `two-google${t}@example.com`;
      await googleNewcomer({ sub: `g-a-${t}`, email });
      refusedWith((await trip('google', { sub: `g-b-${t}`, email })).res, 'other-account');
    });

    test('a banned account is not connected', async () => {
      const person = await passwordAccount({ verified: true });
      await db
        .update(users)
        .set({ bannedAt: sql`now()` })
        .where(eq(users.id, person.id));
      refusedWith((await trip('google', { sub: `g-${tag()}`, email: person.email })).res, 'banned');
      const links = await db
        .select()
        .from(oauthIdentities)
        .where(eq(oauthIdentities.userId, person.id));
      expect(links).toEqual([]);
    });
  });

  describe('no verified email from the provider', () => {
    test('Google with an unverified email', async () => {
      const t = tag();
      const res = (
        await trip('google', { sub: `g-${t}`, email: `u${t}@example.com`, emailVerified: false })
      ).res;
      refusedWith(res, 'no-email');
      expect(new URL(location(res)).searchParams.get('provider')).toBe('google');
    });

    test('GitHub with no verified primary email', async () => {
      const t = tag();
      refusedWith(
        (
          await trip('github', {
            id: 800_000_000 + Math.floor(Math.random() * 1e8),
            login: `g${t}`,
            emails: [
              { email: `p${t}@example.com`, primary: true, verified: false },
              { email: `s${t}@example.com`, primary: false, verified: true },
            ],
          })
        ).res,
        'no-email',
      );
    });
  });

  describe('tampering and failures never sign anyone in', () => {
    const profile = () => ({ sub: `g-${tag()}`, email: `t${tag()}@example.com` });

    test('a callback with another state is refused', async () => {
      const { res, flow } = await start('google');
      const back = fake.approve(location(res), profile());
      const forged = back.replace(/state=[^&]+/, 'state=forged');
      refusedWith(await callback(forged, flow), 'failed');
    });

    test('a callback without the trip cookie (another browser) is refused', async () => {
      const { res } = await start('google');
      refusedWith(await callback(fake.approve(location(res), profile())), 'expired');
    });

    test('a trip started for Google cannot finish at the GitHub callback', async () => {
      const { res, flow } = await start('google');
      const back = fake.approve(location(res), profile()).replace('/google/', '/github/');
      refusedWith(await callback(back, flow), 'expired');
    });

    test('a code works once', async () => {
      const { res, flow } = await start('google');
      const back = fake.approve(location(res), profile());
      expect((await callback(back, flow)).headers.location).toBe(`${testOrigin}/signup/finish`);
      // Replayed with a copy of the old cookie.
      refusedWith(await callback(back, flow), 'failed');
    });

    test('an ID token with the wrong nonce is refused', async () => {
      refusedWith(
        (await trip('google', profile(), { tamper: { nonce: 'replayed' } })).res,
        'failed',
      );
    });

    test('the person pressing Cancel at the provider', async () => {
      const { flow } = await start('google');
      refusedWith(
        await callback('/api/v1/auth/oauth/google/callback?error=access_denied&state=x', flow),
        'cancelled',
      );
    });

    test('a provider outage', async () => {
      refusedWith((await trip('google', profile(), { tamper: { outage: true } })).res, 'failed');
    });
  });

  test('every refusal leaves no half-made account behind', async () => {
    const orphans = await db
      .select({ id: users.id })
      .from(users)
      .leftJoin(userEmails, eq(userEmails.userId, users.id))
      .where(and(sql`${userEmails.id} IS NULL`, sql`${users.deletedAt} IS NULL`));
    expect(orphans).toEqual([]);
  });
});

describe('with no provider keys set', () => {
  const { app } = useTestApp();

  test('no buttons are offered', async () => {
    const res = await request(app).get('/api/v1/auth/oauth/providers').expect(200);
    expect(res.body).toEqual({ providers: [] });
  });

  test('starting goes back to sign-in, saying it is off', async () => {
    const res = await request(app).get('/api/v1/auth/oauth/google').expect(303);
    expect(res.headers.location).toBe(`${testOrigin}/signin?error=off`);
  });
});
