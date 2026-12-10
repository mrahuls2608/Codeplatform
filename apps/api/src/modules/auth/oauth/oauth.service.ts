import { randomBytes } from 'node:crypto';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { withTransaction, type Database } from '../../../db/client.js';
import {
  oauthIdentities,
  oauthSignups,
  userEmails,
  users,
  type OAuthProviderName,
} from '../../../db/schema/index.js';
import { AppError } from '../../../http/errors.js';
import { databaseError, emailTaken, userColumns, usernameTaken } from '../auth.service.js';
import { createSession, hashToken, type SessionUser } from '../sessions.js';
import { usernameProblem } from '../username.js';
import type { OAuthProvider, ProviderProfile } from './providers.js';

/** How long a first sign-in waits for a username. */
export const signupMinutes = 30;

/** Why a sign-in was refused; the sign-in page explains each one. */
export type OAuthRefusal =
  | 'no-email' // the provider has no verified email for this person
  | 'email-in-use' // an account uses the email but hasn't verified it
  | 'other-account' // the account is connected to a different Google/GitHub account
  | 'banned'
  | 'unavailable'; // the account was deleted

export type OAuthOutcome =
  | { kind: 'signed-in'; user: SessionUser; token: string }
  | { kind: 'finish'; signupToken: string }
  | { kind: 'refused'; reason: OAuthRefusal };

type Account = SessionUser & { bannedAt: Date | null; deletedAt: Date | null };

const accountColumns = { ...userColumns, bannedAt: users.bannedAt, deletedAt: users.deletedAt };

/**
 * After the provider vouches for the person (docs/security.md, section 5):
 * 1. already connected → sign in;
 * 2. the provider's verified email is a verified email here → connect, sign in (AC-AUTH-2.2);
 * 3. the email is on an account but unverified → refuse, so nobody can take
 *    over an account by registering its address somewhere else first;
 * 4. otherwise → a new person chooses a username (AC-AUTH-2.1).
 */
export async function signInWithProvider(
  db: Database,
  provider: OAuthProvider,
  profile: ProviderProfile,
  returnTo: string,
): Promise<OAuthOutcome> {
  const connected = await connectedAccount(db, provider.name, profile.providerId);
  if (connected) return signIn(db, connected);

  if (!profile.verifiedEmail) return { kind: 'refused', reason: 'no-email' };

  const [owner] = await db
    .select({ ...accountColumns, verifiedAt: userEmails.verifiedAt })
    .from(userEmails)
    .innerJoin(users, eq(users.id, userEmails.userId))
    .where(eq(userEmails.email, profile.verifiedEmail));

  if (owner) {
    if (!owner.verifiedAt) return { kind: 'refused', reason: 'email-in-use' };
    if (owner.deletedAt) return { kind: 'refused', reason: 'unavailable' };
    if (owner.bannedAt) return { kind: 'refused', reason: 'banned' };
    try {
      await db.insert(oauthIdentities).values({
        provider: provider.name,
        providerId: profile.providerId,
        userId: owner.id,
      });
    } catch (error) {
      const constraint = databaseError(error)?.constraint;
      if (constraint === 'oauth_identities_user_provider_key') {
        return { kind: 'refused', reason: 'other-account' };
      }
      // Two callbacks at once: the other one connected it first.
      if (constraint === 'oauth_identities_provider_provider_id_pk') {
        const now = await connectedAccount(db, provider.name, profile.providerId);
        if (now) return signIn(db, now);
      }
      throw error;
    }
    return signIn(db, owner);
  }

  const signupToken = randomBytes(32).toString('base64url');
  await db.insert(oauthSignups).values({
    tokenHash: hashToken(signupToken),
    provider: provider.name,
    providerId: profile.providerId,
    email: profile.verifiedEmail,
    suggestedUsername: profile.suggestedUsername,
    returnTo,
    expiresAt: sql`now() + make_interval(mins => ${signupMinutes})`,
  });
  return { kind: 'finish', signupToken };
}

async function connectedAccount(
  db: Database,
  provider: OAuthProviderName,
  providerId: string,
): Promise<Account | undefined> {
  const [row] = await db
    .select(accountColumns)
    .from(oauthIdentities)
    .innerJoin(users, eq(users.id, oauthIdentities.userId))
    .where(and(eq(oauthIdentities.provider, provider), eq(oauthIdentities.providerId, providerId)));
  return row;
}

async function signIn(db: Database, account: Account): Promise<OAuthOutcome> {
  if (account.deletedAt) return { kind: 'refused', reason: 'unavailable' };
  if (account.bannedAt) return { kind: 'refused', reason: 'banned' };
  const user: SessionUser = {
    id: account.id,
    username: account.username,
    role: account.role,
    timeZone: account.timeZone,
    createdAt: account.createdAt,
  };
  return { kind: 'signed-in', user, token: await createSession(db, user.id) };
}

const expiredSignup = () =>
  new AppError('BAD_TOKEN', 'This sign-in has expired. Start again with Google or GitHub.');

async function findSignup(db: Database, token: string | undefined) {
  if (!token) return undefined;
  const [row] = await db
    .select()
    .from(oauthSignups)
    .where(
      and(eq(oauthSignups.tokenHash, hashToken(token)), gt(oauthSignups.expiresAt, sql`now()`)),
    );
  return row;
}

/** What the finish page shows: who is signing up, and a username idea. */
export async function pendingSignup(db: Database, token: string | undefined) {
  const row = await findSignup(db, token);
  if (!row) throw expiredSignup();
  return {
    provider: row.provider,
    email: row.email,
    suggestedUsername: row.suggestedUsername,
  };
}

/**
 * AC-AUTH-2.1: makes the account with the chosen username. The provider
 * verified the email, so it counts as verified here. No password is set.
 */
export async function completeSignup(
  db: Database,
  token: string | undefined,
  username: string,
): Promise<{ user: SessionUser; token: string; returnTo: string }> {
  const problem = usernameProblem(username);
  if (problem)
    throw new AppError('VALIDATION_FAILED', undefined, { fields: { username: problem } });

  const signup = await findSignup(db, token);
  if (!signup) throw expiredSignup();

  try {
    const user = await withTransaction(db, async (tx) => {
      // Used once: a second submit finds nothing.
      const removed = await tx
        .delete(oauthSignups)
        .where(eq(oauthSignups.tokenHash, signup.tokenHash))
        .returning({ tokenHash: oauthSignups.tokenHash });
      if (removed.length === 0) throw expiredSignup();

      const [created] = await tx.insert(users).values({ username }).returning(userColumns);
      if (!created) throw new Error('Insert returned no user');
      await tx.insert(userEmails).values({
        userId: created.id,
        email: signup.email,
        isPrimary: true,
        verifiedAt: sql`now()`,
      });
      await tx.insert(oauthIdentities).values({
        provider: signup.provider,
        providerId: signup.providerId,
        userId: created.id,
      });
      return created;
    });
    return { user, token: await createSession(db, user.id), returnTo: signup.returnTo };
  } catch (error) {
    const constraint = databaseError(error)?.constraint;
    if (constraint === 'users_username_key') throw usernameTaken();
    // Someone registered the address, or finished this sign-in, in the meantime.
    if (constraint === 'user_emails_email_key') throw emailTaken();
    if (constraint === 'oauth_identities_provider_provider_id_pk') throw expiredSignup();
    throw error;
  }
}

/** Deletes first sign-ins nobody finished. Returns how many. */
export async function deleteOldOAuthSignups(db: Database): Promise<number> {
  const result = await db.delete(oauthSignups).where(lt(oauthSignups.expiresAt, sql`now()`));
  return result.rowCount ?? 0;
}
