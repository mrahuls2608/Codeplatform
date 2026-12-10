import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { and, eq, sql } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { describe, expect, test, vi } from 'vitest';
import { meSchema, userEmailSchema } from '../../src/contracts/auth.js';
import { emailTokens, sessions, userEmails, users } from '../../src/db/schema/index.js';
import type { Email } from '../../src/email/mailer.js';
import { errorHandler } from '../../src/http/errors.js';
import { deleteOldEmailTokens } from '../../src/modules/auth/email-tokens.js';
import { loadSession, requireUser, requireVerifiedEmail } from '../../src/modules/auth/index.js';
import { errorCode, testOrigin, useTestApp } from '../support/test-app.js';

const password = 'violet-tram-harbour-42';
const newPassword = 'copper-kite-meadow-77';

describe('email links: verification and password reset', () => {
  const { app, database, mailer } = useTestApp();

  let ipCounter = 0;
  const nextIp = () => `203.0.113.${(++ipCounter % 250) + 1}`;
  const unique = () => {
    const tag = randomUUID().slice(0, 8);
    return { username: `e${tag}`, email: `e${tag}@example.com` };
  };

  function post(path: string, body: object, cookie?: string) {
    const req = request(app)
      .post(`/api/v1${path}`)
      .set('Origin', testOrigin)
      .set('X-Forwarded-For', nextIp());
    if (cookie) req.set('Cookie', cookie);
    return req.send(body);
  }

  const getMe = (cookie: string) =>
    request(app).get('/api/v1/auth/me').set('Cookie', cookie).set('X-Forwarded-For', nextIp());

  function cookieOf(res: { headers: Record<string, unknown> }) {
    const lines = ([] as string[]).concat((res.headers['set-cookie'] as string[]) ?? []);
    return lines.find((l) => l.startsWith('__Host-session='))!.split(';')[0]!;
  }

  /** Waits for the next email to `to` with this subject, sent after the request. */
  async function emailTo(to: string, subject: RegExp): Promise<Email> {
    return vi.waitFor(
      () => {
        const found = mailer.sent.findLast((e) => e.to === to && subject.test(e.subject));
        if (!found) throw new Error(`no email to ${to}`);
        return found;
      },
      { timeout: 5000, interval: 20 },
    );
  }

  const sentTo = (to: string, subject: RegExp) =>
    mailer.sent.filter((e) => e.to === to && subject.test(e.subject)).length;

  /** The token from the link in an email, checking it points at the site. */
  function tokenIn(email: Email, page: '/verify-email' | '/reset-password'): string {
    const match = new RegExp(`${testOrigin}${page}\\?token=([A-Za-z0-9_-]{43})`).exec(email.text);
    expect(match, email.text).not.toBeNull();
    expect(email.html).toContain(match![0]);
    return match![1]!;
  }

  async function register() {
    const who = unique();
    const res = await post('/auth/register', { ...who, password }).expect(201);
    const email = await emailTo(who.email, /Confirm your email/);
    const [row] = await database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, who.username));
    return {
      ...who,
      id: row!.id,
      cookie: cookieOf(res),
      verifyToken: tokenIn(email, '/verify-email'),
    };
  }

  /** Waits a moment for background work, to show that nothing was sent. */
  const settle = () => new Promise((r) => setTimeout(r, 150));

  describe('verification', () => {
    test('sign-up emails a link; using it verifies the address', async () => {
      const who = await register();
      const before = meSchema.parse((await getMe(who.cookie).expect(200)).body);
      expect(before.emails[0]).toMatchObject({ email: who.email, verified: false });

      const res = await post('/auth/emails/verify', { token: who.verifyToken }).expect(200);
      expect(userEmailSchema.parse(res.body)).toEqual({
        email: who.email,
        isPrimary: true,
        verified: true,
      });
      const after = meSchema.parse((await getMe(who.cookie).expect(200)).body);
      expect(after.emails[0]?.verified).toBe(true);
    });

    test('the email has plain text and HTML with the same link, and no secrets stored', async () => {
      const who = await register();
      const stored = await database.db
        .select()
        .from(emailTokens)
        .where(eq(emailTokens.userId, who.id));
      expect(stored).toHaveLength(1);
      expect(stored[0]!.tokenHash.toString('base64url')).not.toBe(who.verifyToken);
      expect(stored[0]!.purpose).toBe('VERIFY');
    });

    test('AC-AUTH-4.2: a used link says so', async () => {
      const who = await register();
      await post('/auth/emails/verify', { token: who.verifyToken }).expect(200);
      const again = await post('/auth/emails/verify', { token: who.verifyToken }).expect(400);
      expect(errorCode(again)).toBe('BAD_TOKEN');
      expect((again.body as { error: { message: string } }).error.message).toMatch(
        /expired or was already used/,
      );
    });

    test('AC-AUTH-4.2: an expired link says so', async () => {
      const who = await register();
      await database.db
        .update(emailTokens)
        .set({ expiresAt: sql`now() - interval '1 second'` })
        .where(eq(emailTokens.userId, who.id));
      expect(errorCode(await post('/auth/emails/verify', { token: who.verifyToken }))).toBe(
        'BAD_TOKEN',
      );
    });

    test('a link lasts 24 hours', async () => {
      const who = await register();
      const [row] = await database.db
        .select({ hours: sql<number>`extract(epoch from expires_at - now()) / 3600` })
        .from(emailTokens)
        .where(eq(emailTokens.userId, who.id));
      expect(Number(row!.hours)).toBeGreaterThan(23.9);
      expect(Number(row!.hours)).toBeLessThanOrEqual(24);
    });

    test('made-up and empty tokens are refused', async () => {
      expect(errorCode(await post('/auth/emails/verify', { token: 'x'.repeat(43) }))).toBe(
        'BAD_TOKEN',
      );
      expect(errorCode(await post('/auth/emails/verify', { token: '' }))).toBe('VALIDATION_FAILED');
    });

    test('two clicks at the same moment: exactly one succeeds', async () => {
      const who = await register();
      const results = await Promise.all([
        post('/auth/emails/verify', { token: who.verifyToken }),
        post('/auth/emails/verify', { token: who.verifyToken }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });
  });

  describe('resend', () => {
    test('sends a new link; only the newest one works', async () => {
      const who = await register();
      await post('/auth/emails/resend', { email: who.email }, who.cookie).expect(202);
      await vi.waitFor(() => expect(sentTo(who.email, /Confirm/)).toBe(2));
      const fresh = tokenIn(await emailTo(who.email, /Confirm/), '/verify-email');
      expect(fresh).not.toBe(who.verifyToken);

      expect(errorCode(await post('/auth/emails/verify', { token: who.verifyToken }))).toBe(
        'BAD_TOKEN',
      );
      await post('/auth/emails/verify', { token: fresh }).expect(200);
    });

    test('an address already verified gets the same answer and no email', async () => {
      const who = await register();
      await post('/auth/emails/verify', { token: who.verifyToken }).expect(200);
      await post('/auth/emails/resend', { email: who.email }, who.cookie).expect(202);
      await settle();
      expect(sentTo(who.email, /Confirm/)).toBe(1);
    });

    test("someone else's address is not found, and signing in is needed", async () => {
      const a = await register();
      const b = await register();
      expect(errorCode(await post('/auth/emails/resend', { email: b.email }, a.cookie))).toBe(
        'NOT_FOUND',
      );
      expect(errorCode(await post('/auth/emails/resend', { email: a.email }))).toBe(
        'NOT_SIGNED_IN',
      );
    });

    test('5 emails an hour per person, then 429', async () => {
      const who = await register();
      for (let i = 0; i < 5; i++) {
        await post('/auth/emails/resend', { email: who.email }, who.cookie).expect(202);
      }
      const res = await post('/auth/emails/resend', { email: who.email }, who.cookie).expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  describe('extra addresses', () => {
    test('adds an unverified address and emails it a link', async () => {
      const who = await register();
      const extra = unique().email;
      const res = await post('/auth/emails', { email: extra.toUpperCase() }, who.cookie).expect(
        201,
      );
      expect(userEmailSchema.parse(res.body)).toEqual({
        email: extra,
        isPrimary: false,
        verified: false,
      });
      const token = tokenIn(await emailTo(extra, /Confirm/), '/verify-email');
      await post('/auth/emails/verify', { token }).expect(200);

      const me = meSchema.parse((await getMe(who.cookie)).body);
      expect(me.emails.map((e) => [e.email, e.isPrimary, e.verified])).toEqual([
        [who.email, true, false],
        [extra, false, true],
      ]);
    });

    test('an address on any account is refused', async () => {
      const a = await register();
      const b = await register();
      const res = await post('/auth/emails', { email: b.email }, a.cookie).expect(409);
      expect(errorCode(res)).toBe('EMAIL_TAKEN');
    });

    test('at most 5 addresses per person', async () => {
      const who = await register();
      // Rows added directly, so the hourly email limit doesn't get in the way.
      for (let i = 0; i < 4; i++) {
        await database.db.insert(userEmails).values({ userId: who.id, email: unique().email });
      }
      const res = await post('/auth/emails', { email: unique().email }, who.cookie).expect(400);
      expect((res.body as { error: { fields: { email: string } } }).error.fields.email).toMatch(
        /up to 5/,
      );
    });
  });

  describe('forgot password', () => {
    test('AC-AUTH-5.1: the same 202 for an unknown and a known address', async () => {
      const who = await register();
      const unknown = unique().email;
      const a = await post('/auth/password/forgot', { email: unknown }).expect(202);
      const b = await post('/auth/password/forgot', { email: who.email }).expect(202);
      expect(a.text).toBe(b.text);
      expect(a.headers['content-length']).toBe(b.headers['content-length']);

      await emailTo(who.email, /Reset your/);
      await settle();
      expect(sentTo(unknown, /./)).toBe(0);
    });

    test('a reset link lasts 1 hour', async () => {
      const who = await register();
      await post('/auth/password/forgot', { email: who.email }).expect(202);
      await emailTo(who.email, /Reset your/);
      const [row] = await database.db
        .select({ minutes: sql<number>`extract(epoch from expires_at - now()) / 60` })
        .from(emailTokens)
        .where(and(eq(emailTokens.userId, who.id), eq(emailTokens.purpose, 'RESET')));
      expect(Number(row!.minutes)).toBeGreaterThan(59);
      expect(Number(row!.minutes)).toBeLessThanOrEqual(60);
    });

    test('admins and banned people get no reset email', async () => {
      const admin = await register();
      const banned = await register();
      await database.db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, admin.id));
      await database.db
        .update(users)
        .set({ bannedAt: sql`now()` })
        .where(eq(users.id, banned.id));
      await post('/auth/password/forgot', { email: admin.email }).expect(202);
      await post('/auth/password/forgot', { email: banned.email }).expect(202);
      await settle();
      expect(sentTo(admin.email, /Reset/)).toBe(0);
      expect(sentTo(banned.email, /Reset/)).toBe(0);
    });

    test('at most 3 reset emails an hour to one address, still answering 202', async () => {
      const who = await register();
      for (let i = 0; i < 5; i++) {
        await post('/auth/password/forgot', { email: who.email }).expect(202);
      }
      await vi.waitFor(() => expect(sentTo(who.email, /Reset/)).toBe(3));
      // And no fourth arrives later.
      await settle();
      expect(sentTo(who.email, /Reset/)).toBe(3);
    });
  });

  describe('reset password', () => {
    async function resetLinkFor(email: string) {
      await post('/auth/password/forgot', { email }).expect(202);
      return tokenIn(await emailTo(email, /Reset your/), '/reset-password');
    }

    test('AC-AUTH-5.2: sets the password, ends every session, and the link is single use', async () => {
      const who = await register();
      const second = cookieOf(
        await post('/auth/login', { email: who.email, password }).expect(200),
      );
      const token = await resetLinkFor(who.email);

      const res = await post('/auth/password/reset', { token, password: newPassword }).expect(204);
      expect(([] as string[]).concat(res.headers['set-cookie'] as unknown as string[])[0]).toMatch(
        /^__Host-session=;/,
      );
      await getMe(who.cookie).expect(401);
      await getMe(second).expect(401);
      const left = await database.db.select().from(sessions).where(eq(sessions.userId, who.id));
      expect(left).toHaveLength(0);

      expect(errorCode(await post('/auth/login', { email: who.email, password }))).toBe(
        'WRONG_CREDENTIALS',
      );
      await post('/auth/login', { email: who.email, password: newPassword }).expect(200);

      const again = await post('/auth/password/reset', { token, password: newPassword });
      expect(errorCode(again)).toBe('BAD_TOKEN');
    });

    test('a weak password is refused without using up the link', async () => {
      const who = await register();
      const token = await resetLinkFor(who.email);
      const weak = await post('/auth/password/reset', { token, password: 'password123' }).expect(
        400,
      );
      expect(
        (weak.body as { error: { fields: { password: string } } }).error.fields.password,
      ).toMatch(/common/);
      await post('/auth/password/reset', { token, password: newPassword }).expect(204);
    });

    test('resetting proves the address, so it becomes verified', async () => {
      const who = await register();
      const token = await resetLinkFor(who.email);
      await post('/auth/password/reset', { token, password: newPassword }).expect(204);
      const [row] = await database.db
        .select({ verifiedAt: userEmails.verifiedAt })
        .from(userEmails)
        .where(eq(userEmails.email, who.email));
      expect(row!.verifiedAt).not.toBeNull();
    });

    test('a verification link cannot reset a password, nor the other way round', async () => {
      const who = await register();
      expect(
        errorCode(
          await post('/auth/password/reset', { token: who.verifyToken, password: newPassword }),
        ),
      ).toBe('BAD_TOKEN');
      const resetToken = await resetLinkFor(who.email);
      expect(errorCode(await post('/auth/emails/verify', { token: resetToken }))).toBe('BAD_TOKEN');
    });

    test('an expired reset link is refused', async () => {
      const who = await register();
      const token = await resetLinkFor(who.email);
      await database.db
        .update(emailTokens)
        .set({ expiresAt: sql`now() - interval '1 second'` })
        .where(and(eq(emailTokens.userId, who.id), eq(emailTokens.purpose, 'RESET')));
      expect(errorCode(await post('/auth/password/reset', { token, password: newPassword }))).toBe(
        'BAD_TOKEN',
      );
    });
  });

  describe('requireVerifiedEmail', () => {
    const guarded = express();
    guarded.use(cookieParser());
    guarded.use(loadSession(database.db));
    guarded.get('/guarded', requireUser, requireVerifiedEmail(database.db), (_req, res) => {
      res.json({ ok: true });
    });
    guarded.use(errorHandler);

    test('AC-AUTH-4.1: refused until an address is verified', async () => {
      const who = await register();
      const refused = await request(guarded).get('/guarded').set('Cookie', who.cookie).expect(403);
      expect(errorCode(refused)).toBe('EMAIL_NOT_VERIFIED');

      await post('/auth/emails/verify', { token: who.verifyToken }).expect(200);
      await request(guarded).get('/guarded').set('Cookie', who.cookie).expect(200);
    });
  });

  test('deleteOldEmailTokens removes links that ended over a day ago', async () => {
    const who = await register();
    await database.db
      .update(emailTokens)
      .set({ expiresAt: sql`now() - interval '2 days'` })
      .where(eq(emailTokens.userId, who.id));
    expect(await deleteOldEmailTokens(database.db)).toBeGreaterThanOrEqual(1);
    const left = await database.db.select().from(emailTokens).where(eq(emailTokens.userId, who.id));
    expect(left).toHaveLength(0);
  });
});
