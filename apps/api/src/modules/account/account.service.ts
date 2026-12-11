import { randomBytes } from 'node:crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Profile } from '../../contracts/account.js';
import { withTransaction, type Database } from '../../db/client.js';
import {
  emailTokens,
  oauthIdentities,
  oauthSignups,
  sessions,
  userEmails,
  users,
} from '../../db/schema/index.js';
import { ownsOpenWorkspace } from '../workspaces/workspaces.service.js';
import { AppError } from '../../http/errors.js';
import {
  databaseError,
  hashPassword,
  passwordProblem,
  usernameProblem,
  usernameTaken,
  verifyPassword,
  type SessionUser,
} from '../auth/index.js';

/** docs/security.md, section 5: deleting an account needs a recent sign-in. */
export const recentSignInMinutes = 15;

const invalid = (fields: Record<string, string>) =>
  new AppError('VALIDATION_FAILED', undefined, { fields });

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone.includes('/') || zone === 'UTC';
  } catch {
    return false;
  }
}

/** PATCH /users/me (AUTH-6 settings): username, time zone, primary email. */
export async function updateMe(
  db: Database,
  user: SessionUser,
  input: {
    username?: string | undefined;
    timeZone?: string | undefined;
    primaryEmail?: string | undefined;
  },
): Promise<SessionUser> {
  const fields: Record<string, string> = {};
  if (input.username !== undefined && input.username !== user.username) {
    const problem = usernameProblem(input.username);
    if (problem) fields.username = problem;
  }
  if (input.timeZone !== undefined && !isTimeZone(input.timeZone)) {
    fields.timeZone = 'Pick a time zone from the list.';
  }
  if (Object.keys(fields).length > 0) throw invalid(fields);

  await withTransaction(db, async (tx) => {
    const changes: { username?: string; timeZone?: string } = {};
    if (input.username !== undefined && input.username !== user.username) {
      changes.username = input.username;
    }
    if (input.timeZone !== undefined) changes.timeZone = input.timeZone;
    if (Object.keys(changes).length > 0) {
      try {
        await tx.update(users).set(changes).where(eq(users.id, user.id));
      } catch (error) {
        if (databaseError(error)?.constraint === 'users_username_key') throw usernameTaken();
        throw error;
      }
    }

    if (input.primaryEmail !== undefined) {
      const [target] = await tx
        .select({ email: userEmails.email, verifiedAt: userEmails.verifiedAt })
        .from(userEmails)
        .where(and(eq(userEmails.userId, user.id), eq(userEmails.email, input.primaryEmail)));
      if (!target) throw invalid({ primaryEmail: "This email isn't on your account." });
      if (!target.verifiedAt) {
        throw invalid({ primaryEmail: 'Verify this email before making it your main one.' });
      }
      // One primary per person: clear the old one first (a partial unique index).
      await tx
        .update(userEmails)
        .set({ isPrimary: false })
        .where(and(eq(userEmails.userId, user.id), eq(userEmails.isPrimary, true)));
      await tx
        .update(userEmails)
        .set({ isPrimary: true })
        .where(and(eq(userEmails.userId, user.id), eq(userEmails.email, input.primaryEmail)));
    }
  });

  const [row] = await db
    .select({ username: users.username, timeZone: users.timeZone })
    .from(users)
    .where(eq(users.id, user.id));
  return { ...user, ...row };
}

/** DELETE /auth/emails/:email: removes an extra address; the main one stays. */
export async function removeEmail(db: Database, userId: string, email: string): Promise<void> {
  const [row] = await db
    .select({ isPrimary: userEmails.isPrimary })
    .from(userEmails)
    .where(and(eq(userEmails.userId, userId), eq(userEmails.email, email)));
  if (!row) throw new AppError('NOT_FOUND', "This email isn't on your account.");
  if (row.isPrimary) {
    throw new AppError('NOT_ALLOWED', 'Make another email your main one before removing this one.');
  }
  await withTransaction(db, async (tx) => {
    await tx
      .delete(userEmails)
      .where(and(eq(userEmails.userId, userId), eq(userEmails.email, email)));
    await tx
      .delete(emailTokens)
      .where(and(eq(emailTokens.userId, userId), eq(emailTokens.email, email)));
  });
}

/**
 * For sensitive actions (docs/security.md, section 5): the password for people
 * who have one, otherwise a sign-in from the last few minutes.
 */
export async function confirmIdentity(
  db: Database,
  userId: string,
  signedInAt: Date | undefined,
  password: string | undefined,
): Promise<void> {
  const [account] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (account?.passwordHash) {
    if (!password) throw invalid({ password: 'Enter your password.' });
    if (!(await verifyPassword(account.passwordHash, password))) {
      throw invalid({ password: 'This password is wrong.' });
    }
  } else if (!isRecent(signedInAt)) {
    throw needsRecentSignIn();
  }
}

function isRecent(signedInAt: Date | undefined): boolean {
  return (
    signedInAt !== undefined && Date.now() - signedInAt.getTime() < recentSignInMinutes * 60_000
  );
}

const needsRecentSignIn = () =>
  new AppError(
    'NOT_ALLOWED',
    `Sign in again with Google or GitHub, then do this within ${recentSignInMinutes} minutes.`,
  );

/**
 * POST /auth/password/change: with the current password, or, for someone who
 * only uses Google or GitHub, after a recent sign-in. Other sessions end.
 */
export async function changePassword(
  db: Database,
  user: SessionUser,
  session: { tokenHash?: Buffer | undefined; signedInAt?: Date | undefined },
  input: { currentPassword?: string | undefined; newPassword: string },
): Promise<void> {
  const [account] = await db
    .select({ passwordHash: users.passwordHash, role: users.role })
    .from(users)
    .where(eq(users.id, user.id));
  if (account?.role === 'ADMIN') {
    throw new AppError('NOT_ALLOWED', 'Admins sign in with Google or GitHub only.');
  }
  if (account?.passwordHash) {
    if (!input.currentPassword) throw invalid({ currentPassword: 'Enter your current password.' });
    if (!(await verifyPassword(account.passwordHash, input.currentPassword))) {
      throw invalid({ currentPassword: 'This password is wrong.' });
    }
  } else if (!isRecent(session.signedInAt)) {
    throw needsRecentSignIn();
  }
  const problem = passwordProblem(input.newPassword);
  if (problem) throw invalid({ newPassword: problem });

  const passwordHash = await hashPassword(input.newPassword);
  await withTransaction(db, async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
    // Sessions elsewhere end; this one stays.
    await tx
      .delete(sessions)
      .where(
        session.tokenHash
          ? and(eq(sessions.userId, user.id), ne(sessions.tokenHash, session.tokenHash))
          : eq(sessions.userId, user.id),
      );
  });
}

/**
 * DELETE /users/me (AUTH-6, AC-AUTH-6.1). The row stays, so contest results
 * keep their place under `deleted-…`, but everything personal goes: emails,
 * password, Google and GitHub links, sessions and links in flight. Code and
 * answers are removed by their phases' tables (ON DELETE rules). Owners of
 * contest or company accounts are refused once those exist (AC-AUTH-6.2).
 */
export async function deleteMe(
  db: Database,
  user: SessionUser,
  session: { signedInAt?: Date | undefined },
  input: { password?: string | undefined; confirmUsername: string },
): Promise<void> {
  if (input.confirmUsername.trim().toLowerCase() !== user.username.toLowerCase()) {
    throw invalid({ confirmUsername: 'Type your username exactly to confirm.' });
  }
  if (user.role === 'ADMIN') {
    throw new AppError('NOT_ALLOWED', 'Ask another admin to remove your admin role first.');
  }
  if (await ownsOpenWorkspace(db, user.id)) {
    throw new AppError(
      'OWNS_WORKSPACE',
      'Close your contest or company account, or hand it to someone else, first.',
    );
  }
  const [account] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id));
  if (account?.passwordHash) {
    if (!input.password) throw invalid({ password: 'Enter your password.' });
    if (!(await verifyPassword(account.passwordHash, input.password))) {
      throw invalid({ password: 'This password is wrong.' });
    }
  } else if (!isRecent(session.signedInAt)) {
    throw needsRecentSignIn();
  }

  const emails = await db
    .select({ email: userEmails.email })
    .from(userEmails)
    .where(eq(userEmails.userId, user.id));

  await withTransaction(db, async (tx) => {
    await tx
      .update(users)
      .set({
        username: `deleted-${randomBytes(6).toString('hex')}`,
        passwordHash: null,
        mutedUntil: null,
        deletedAt: sql`now()`,
      })
      .where(eq(users.id, user.id));
    await tx.delete(userEmails).where(eq(userEmails.userId, user.id));
    await tx.delete(oauthIdentities).where(eq(oauthIdentities.userId, user.id));
    await tx.delete(emailTokens).where(eq(emailTokens.userId, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    for (const { email } of emails) {
      await tx.delete(oauthSignups).where(eq(oauthSignups.email, email));
    }
  });
}

/** GET /users/:username: the public profile; deleted and banned people are 404. */
export async function findProfile(db: Database, username: string): Promise<Profile | null> {
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      rating: users.rating,
      ratedContests: users.ratedContests,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(
      and(
        sql`lower(${users.username}) = lower(${username})`,
        isNull(users.deletedAt),
        isNull(users.bannedAt),
      ),
    );
  if (!row) return null;
  const [solved, streak] = await Promise.all([solvedCounts(db, row.id), streaks(db, row.id)]);
  return {
    username: row.username,
    rating: row.rating,
    ratedContests: row.ratedContests,
    createdAt: row.createdAt.toISOString(),
    solved,
    streak,
  };
}

async function solvedCounts(db: Database, userId: string): Promise<Profile['solved']> {
  const result = await db.execute<{ difficulty: string | null; n: number }>(sql`
    SELECT q.difficulty, count(*)::int AS n
    FROM solves s JOIN questions q ON q.id = s.question_id
    WHERE s.user_id = ${userId} AND q.workspace_id IS NULL
    GROUP BY q.difficulty`);
  const by = (d: string) => result.rows.find((r) => r.difficulty === d)?.n ?? 0;
  const easy = by('EASY');
  const medium = by('MEDIUM');
  const hard = by('HARD');
  return { total: easy + medium + hard, easy, medium, hard };
}

/**
 * Current and best runs of days with a first solve (docs/prd.md, section 6.7). The current
 * streak lives until the end of the day after the last counted day, in their time zone.
 */
export async function streaks(db: Database, userId: string): Promise<Profile['streak']> {
  const result = await db.execute<{ current: number | null; best: number | null }>(sql`
    WITH days AS (
      SELECT DISTINCT solved_on AS day FROM solves WHERE user_id = ${userId}
    ), runs AS (
      SELECT min(day) AS first, max(day) AS last, count(*)::int AS length
      FROM (SELECT day, day - (row_number() OVER (ORDER BY day))::int AS grp FROM days) d
      GROUP BY grp
    ), today AS (
      SELECT (now() AT TIME ZONE time_zone)::date AS day FROM users WHERE id = ${userId}
    )
    SELECT
      (SELECT length FROM runs, today WHERE runs.last >= today.day - 1 ORDER BY runs.last DESC LIMIT 1) AS current,
      (SELECT max(length) FROM runs) AS best`);
  const row = result.rows[0];
  return { current: row?.current ?? 0, best: row?.best ?? 0 };
}
