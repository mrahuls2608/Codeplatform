import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.js';
import { emailTokens, type EmailTokenPurpose } from '../../db/schema/index.js';
import { hashToken } from './sessions.js';

/** docs/security.md, section 5: verification lasts 24 hours, reset 1 hour. */
const lifetimeMinutes: Record<EmailTokenPurpose, number> = { VERIFY: 24 * 60, RESET: 60 };

type Db = Database | Transaction;

/**
 * A new single-use link token for `email`. Earlier unused tokens for the same
 * person, address and purpose stop working, so only the newest email counts.
 */
export async function createEmailToken(
  db: Db,
  input: { userId: string; email: string; purpose: EmailTokenPurpose },
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db
    .delete(emailTokens)
    .where(
      and(
        eq(emailTokens.userId, input.userId),
        eq(emailTokens.email, input.email),
        eq(emailTokens.purpose, input.purpose),
        isNull(emailTokens.usedAt),
      ),
    );
  await db.insert(emailTokens).values({
    tokenHash: hashToken(token),
    ...input,
    expiresAt: sql`now() + make_interval(mins => ${lifetimeMinutes[input.purpose]})`,
  });
  return token;
}

/**
 * Uses a token once: marks it used and returns who it was for, or null when
 * it's unknown, used, expired or for another purpose. One UPDATE, so two
 * clicks at the same moment can't both succeed.
 */
export async function useEmailToken(
  db: Db,
  token: string,
  purpose: EmailTokenPurpose,
): Promise<{ userId: string; email: string } | null> {
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(emailTokens.tokenHash, hashToken(token)),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, sql`now()`),
      ),
    )
    .returning({ userId: emailTokens.userId, email: emailTokens.email });
  return row ?? null;
}

/** Deletes tokens that ended more than a day ago. Returns how many. */
export async function deleteOldEmailTokens(db: Database): Promise<number> {
  const result = await db
    .delete(emailTokens)
    .where(lt(emailTokens.expiresAt, sql`now() - interval '1 day'`));
  return result.rowCount ?? 0;
}
