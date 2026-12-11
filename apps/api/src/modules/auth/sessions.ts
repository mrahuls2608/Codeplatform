import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { sessions, users } from '../../db/schema/index.js';

/** docs/security.md, section 5: 14 days, renewed with use. */
export const sessionDays = 14;
/** Renew at most once a day, so most requests don't write. */
const renewWhenLeft = sql`interval '13 days'`;

export type SessionUser = {
  id: string;
  username: string;
  role: 'USER' | 'REVIEWER' | 'ADMIN';
  timeZone: string;
  createdAt: Date;
};

export type FoundSession = {
  user: SessionUser;
  tokenHash: Buffer;
  renewed: boolean;
  signedInAt: Date;
};

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** 32 random bytes for the cookie; only their hash is stored. */
export async function createSession(db: Database, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: sql`now() + make_interval(days => ${sessionDays})`,
  });
  return token;
}

/**
 * The live session for a cookie token, or null. Expired sessions and banned or
 * deleted users don't count. A session with under 13 days left is renewed.
 */
export async function findSession(db: Database, token: string): Promise<FoundSession | null> {
  const tokenHash = hashToken(token);
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      timeZone: users.timeZone,
      createdAt: users.createdAt,
      renew: sql<boolean>`${sessions.expiresAt} < now() + ${renewWhenLeft}`,
      signedInAt: sessions.createdAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, sql`now()`),
        isNull(users.bannedAt),
        isNull(users.deletedAt),
      ),
    );
  if (!row) return null;

  const { renew, signedInAt, ...user } = row;
  if (renew) {
    await db
      .update(sessions)
      .set({ expiresAt: sql`now() + make_interval(days => ${sessionDays})` })
      .where(eq(sessions.tokenHash, tokenHash));
  }
  return { user, tokenHash, renewed: renew, signedInAt };
}

export async function deleteSession(db: Database, tokenHash: Buffer): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

/** Deletes sessions that ended. Returns how many. */
export async function deleteExpiredSessions(db: Database): Promise<number> {
  const result = await db.delete(sessions).where(sql`${sessions.expiresAt} <= now()`);
  return result.rowCount ?? 0;
}
