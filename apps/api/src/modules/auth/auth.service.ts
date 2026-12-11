import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import type { Me, User } from '../../contracts/auth.js';
import { withTransaction, type Database } from '../../db/client.js';
import { oauthIdentities, userEmails, users } from '../../db/schema/index.js';
import { workspacesOf } from '../workspaces/workspaces.service.js';
import { AppError } from '../../http/errors.js';
import { hashPassword, passwordProblem, verifyNothing, verifyPassword } from './password.js';
import { createSession, type SessionUser } from './sessions.js';
import { usernameProblem } from './username.js';

export const emailTaken = () =>
  new AppError('EMAIL_TAKEN', 'This email is already registered.', {
    fields: { email: 'This email is already registered. Sign in instead.' },
  });
export const usernameTaken = () =>
  new AppError('USERNAME_TAKEN', 'This username is taken.', {
    fields: { username: 'This username is taken. Try another.' },
  });

/** The driver's error, which Drizzle wraps in its own error as `cause`. */
export function databaseError(error: unknown): DatabaseError | undefined {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e instanceof DatabaseError) return e;
  }
  return undefined;
}

/** The same answer for a wrong password and an unknown email (AC-AUTH-3.2). */
export const wrongCredentials = () =>
  new AppError('WRONG_CREDENTIALS', 'The email or password is wrong.');

export function toUser(user: SessionUser): User {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    timeZone: user.timeZone,
    createdAt: user.createdAt.toISOString(),
  };
}

export const userColumns = {
  id: users.id,
  username: users.username,
  role: users.role,
  timeZone: users.timeZone,
  createdAt: users.createdAt,
};

/**
 * AUTH-1: creates the person and their primary email, then signs them in.
 * The email is unverified; verification arrives in task 2.2.
 */
export async function register(
  db: Database,
  input: { username: string; email: string; password: string },
): Promise<{ user: SessionUser; token: string }> {
  const fields: Record<string, string> = {};
  const usernameIssue = usernameProblem(input.username);
  if (usernameIssue) fields.username = usernameIssue;
  const passwordIssue = passwordProblem(input.password);
  if (passwordIssue) fields.password = passwordIssue;
  if (Object.keys(fields).length > 0)
    throw new AppError('VALIDATION_FAILED', undefined, { fields });

  const passwordHash = await hashPassword(input.password);
  try {
    const user = await withTransaction(db, async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ username: input.username, passwordHash })
        .returning(userColumns);
      if (!created) throw new Error('Insert returned no user');
      await tx
        .insert(userEmails)
        .values({ userId: created.id, email: input.email, isPrimary: true });
      return created;
    });
    return { user, token: await createSession(db, user.id) };
  } catch (error) {
    // The unique indexes decide, so two people registering at once can't both win.
    const pgError = databaseError(error);
    if (pgError?.code === '23505') {
      if (pgError.constraint === 'user_emails_email_key') throw emailTaken();
      if (pgError.constraint === 'users_username_key') throw usernameTaken();
    }
    throw error;
  }
}

/** AUTH-3: checks the password and starts a session. */
export async function login(
  db: Database,
  input: { email: string; password: string },
): Promise<{ user: SessionUser; token: string }> {
  const [found] = await db
    .select({ ...userColumns, passwordHash: users.passwordHash, bannedAt: users.bannedAt })
    .from(userEmails)
    .innerJoin(users, eq(users.id, userEmails.userId))
    .where(and(eq(userEmails.email, input.email), isNull(users.deletedAt)));

  if (!found?.passwordHash) {
    // Unknown email, or a person who only uses Google or GitHub.
    await verifyNothing(input.password);
    throw wrongCredentials();
  }
  if (!(await verifyPassword(found.passwordHash, input.password))) throw wrongCredentials();

  // Told only after the right password, so these reveal nothing to a guesser.
  if (found.bannedAt) throw new AppError('NOT_ALLOWED', 'This account is banned.');
  if (found.role === 'ADMIN') {
    throw new AppError('NOT_ALLOWED', 'Admins sign in with Google or GitHub.');
  }

  const user: SessionUser = {
    id: found.id,
    username: found.username,
    role: found.role,
    timeZone: found.timeZone,
    createdAt: found.createdAt,
  };
  return { user, token: await createSession(db, user.id) };
}

/** GET /auth/me: the person and their emails, primary first. */
export async function me(db: Database, user: SessionUser): Promise<Me> {
  const emails = await db
    .select({
      email: userEmails.email,
      isPrimary: userEmails.isPrimary,
      verifiedAt: userEmails.verifiedAt,
    })
    .from(userEmails)
    .where(eq(userEmails.userId, user.id))
    .orderBy(desc(userEmails.isPrimary), asc(userEmails.email));
  const [account] = await db
    .select({ hasPassword: sql<boolean>`${users.passwordHash} IS NOT NULL` })
    .from(users)
    .where(eq(users.id, user.id));
  const providers = await db
    .select({ provider: oauthIdentities.provider })
    .from(oauthIdentities)
    .where(eq(oauthIdentities.userId, user.id))
    .orderBy(asc(oauthIdentities.provider));
  return {
    user: toUser(user),
    emails: emails.map((e) => ({
      email: e.email,
      isPrimary: e.isPrimary,
      verified: e.verifiedAt !== null,
    })),
    signIn: [
      ...(account?.hasPassword ? (['PASSWORD'] as const) : []),
      ...providers.map((p) => p.provider),
    ],
    workspaces: await workspacesOf(db, user.id),
  };
}
