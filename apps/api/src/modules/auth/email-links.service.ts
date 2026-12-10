import { and, count, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { UserEmail } from '../../contracts/auth.js';
import { withTransaction, type Database } from '../../db/client.js';
import { sessions, userEmails, users } from '../../db/schema/index.js';
import type { Email, Mailer } from '../../email/mailer.js';
import { AppError } from '../../http/errors.js';
import type { Logger } from '../../logger.js';
import { hitRateLimit, tooManyRequests } from '../../http/rate-limit.js';
import { createEmailToken, useEmailToken } from './email-tokens.js';
import { resetPasswordEmail, verifyEmail } from './emails.js';
import { hashPassword, passwordProblem } from './password.js';

export type EmailLinkDeps = { db: Database; mailer: Mailer; appOrigin: string };

/** People can keep a few addresses, such as a personal and a college one. */
const maxEmailsPerPerson = 5;
/** Emails asked for by one person (resend, add) per hour. */
const sendsPerHour = 5;
/** Reset emails to one address per hour, so nobody can flood an inbox. */
const resetsPerAddressPerHour = 3;

export const badToken = () =>
  new AppError('BAD_TOKEN', 'This link has expired or was already used. Ask for a new one.');

/**
 * Sends without holding up the response. A failed send is logged (never the
 * address or link) and the person can ask again.
 */
export function sendLater(mailer: Mailer, log: Logger, email: Email, kind: string): void {
  mailer.send(email).catch((error: unknown) => {
    log.error({ err: error, kind }, 'Email not sent');
  });
}

/**
 * Creates a verification link for one address and emails it, after the
 * response. Any failure is logged; the person can ask for another.
 */
export function sendVerificationLater(
  { db, appOrigin, mailer }: EmailLinkDeps,
  log: Logger,
  user: { id: string; username: string },
  email: string,
): void {
  createEmailToken(db, { userId: user.id, email, purpose: 'VERIFY' })
    .then((token) => {
      const url = `${appOrigin}/verify-email?token=${token}`;
      return mailer.send(verifyEmail({ to: email, username: user.username, url }));
    })
    .catch((error: unknown) => {
      log.error({ err: error, kind: 'verify' }, 'Email not sent');
    });
}

/** POST /auth/emails/verify: proves an address. */
export async function verifyEmailToken(db: Database, token: string): Promise<UserEmail> {
  return withTransaction(db, async (tx) => {
    const used = await useEmailToken(tx, token, 'VERIFY');
    if (!used) throw badToken();
    const [row] = await tx
      .update(userEmails)
      .set({ verifiedAt: sql`coalesce(${userEmails.verifiedAt}, now())` })
      .where(and(eq(userEmails.userId, used.userId), eq(userEmails.email, used.email)))
      .returning({ email: userEmails.email, isPrimary: userEmails.isPrimary });
    // The address was removed from the account after the email was sent.
    if (!row) throw badToken();
    return { ...row, verified: true };
  });
}

/** The person's own row for an address, if it's on their account. */
export async function emailOnAccount(db: Database, userId: string, email: string) {
  const [row] = await db
    .select({ email: userEmails.email, verifiedAt: userEmails.verifiedAt })
    .from(userEmails)
    .where(and(eq(userEmails.userId, userId), eq(userEmails.email, email)));
  return row;
}

/** Counts an email a person asked for; refuses past the hourly limit. */
export async function countSend(db: Database, userId: string): Promise<void> {
  const { count: sent, resetIn } = await hitRateLimit(db, `email-send:user:${userId}`, 3600);
  if (sent > sendsPerHour) {
    throw tooManyRequests(resetIn);
  }
}

/** POST /auth/emails: adds an unverified address. */
export async function addEmail(db: Database, userId: string, email: string): Promise<UserEmail> {
  const [{ total } = { total: 0 }] = await db
    .select({ total: count() })
    .from(userEmails)
    .where(eq(userEmails.userId, userId));
  if (total >= maxEmailsPerPerson) {
    throw new AppError('VALIDATION_FAILED', undefined, {
      fields: { email: `You can keep up to ${maxEmailsPerPerson} email addresses.` },
    });
  }
  const [row] = await db
    .insert(userEmails)
    .values({ userId, email, isPrimary: false })
    .onConflictDoNothing()
    .returning({ email: userEmails.email, isPrimary: userEmails.isPrimary });
  if (!row) {
    throw new AppError('EMAIL_TAKEN', 'This email is already registered.', {
      fields: { email: 'This email is already on an account.' },
    });
  }
  return { ...row, verified: false };
}

/**
 * POST /auth/password/forgot. Called after the 202 is sent, so the answer and
 * its timing are the same whether or not the address has an account
 * (AC-AUTH-5.1). Admins, banned and deleted people get nothing.
 */
export async function requestPasswordReset(
  deps: EmailLinkDeps,
  log: Logger,
  email: string,
): Promise<void> {
  const { db, appOrigin, mailer } = deps;
  const [found] = await db
    .select({ id: users.id, username: users.username })
    .from(userEmails)
    .innerJoin(users, eq(users.id, userEmails.userId))
    .where(
      and(
        eq(userEmails.email, email),
        isNull(users.deletedAt),
        isNull(users.bannedAt),
        ne(users.role, 'ADMIN'),
      ),
    );
  if (!found) return;

  const { count: sent } = await hitRateLimit(db, `reset-email:${email}`, 3600);
  if (sent > resetsPerAddressPerHour) return;

  const token = await createEmailToken(db, { userId: found.id, email, purpose: 'RESET' });
  const url = `${appOrigin}/reset-password?token=${token}`;
  sendLater(mailer, log, resetPasswordEmail({ to: email, username: found.username, url }), 'reset');
}

/**
 * POST /auth/password/reset: sets the password and ends every session
 * (AC-AUTH-5.2). The address the link went to is now proven, so it's
 * marked verified too.
 */
export async function resetPassword(db: Database, token: string, password: string): Promise<void> {
  // Check the password first, so a weak one doesn't use up the link.
  const problem = passwordProblem(password);
  if (problem)
    throw new AppError('VALIDATION_FAILED', undefined, { fields: { password: problem } });
  const passwordHash = await hashPassword(password);

  await withTransaction(db, async (tx) => {
    const used = await useEmailToken(tx, token, 'RESET');
    if (!used) throw badToken();
    await tx.update(users).set({ passwordHash }).where(eq(users.id, used.userId));
    await tx.delete(sessions).where(eq(sessions.userId, used.userId));
    await tx
      .update(userEmails)
      .set({ verifiedAt: sql`now()` })
      .where(
        and(
          eq(userEmails.userId, used.userId),
          eq(userEmails.email, used.email),
          isNull(userEmails.verifiedAt),
        ),
      );
  });
}

/** Whether the person has at least one verified address (AUTH-4). */
export async function hasVerifiedEmail(db: Database, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(userEmails)
    .where(and(eq(userEmails.userId, userId), isNotNull(userEmails.verifiedAt)))
    .limit(1);
  return !!row;
}
