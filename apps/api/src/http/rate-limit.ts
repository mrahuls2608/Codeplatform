import type { Request, RequestHandler } from 'express';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { AppError } from './errors.js';

export type RateLimitRule = {
  /** Short name kept in the key, such as `global` or `login`. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Who is counted. Defaults to the client IP. */
  keyOf?: (req: Request) => string;
};

/**
 * Fixed-window rate limit stored in PostgreSQL (docs/tech-stack.md, section 4).
 * The database clock decides the window, so every API process agrees.
 */
export function rateLimit(db: Database, rule: RateLimitRule): RequestHandler {
  const keyOf = rule.keyOf ?? ((req: Request) => `ip:${req.ip ?? 'unknown'}`);
  const window = rule.windowSeconds;

  return async (req, res, next) => {
    const key = `${rule.name}:${keyOf(req)}`;
    const result = await db.execute<{ count: number; reset_in: number }>(sql`
      INSERT INTO rate_limits AS r (key, window_start, count)
      VALUES (
        ${key},
        to_timestamp(floor(extract(epoch FROM now()) / ${window}) * ${window}),
        1
      )
      ON CONFLICT (key, window_start) DO UPDATE SET count = r.count + 1
      RETURNING
        r.count,
        ceil(extract(epoch FROM r.window_start) + ${window} - extract(epoch FROM now()))::int
          AS reset_in
    `);
    const row = result.rows[0];
    if (!row) throw new Error('Rate limit query returned no row');

    const resetIn = Math.max(1, Number(row.reset_in));
    res.set({
      'RateLimit-Limit': String(rule.limit),
      'RateLimit-Remaining': String(Math.max(0, rule.limit - row.count)),
      'RateLimit-Reset': String(resetIn),
    });
    if (row.count > rule.limit) {
      throw new AppError('TOO_MANY_REQUESTS', undefined, {
        headers: { 'Retry-After': String(resetIn) },
      });
    }
    next();
  };
}

/** Deletes windows that ended more than an hour ago. Returns the rows removed. */
export async function deleteExpiredRateLimits(db: Database): Promise<number> {
  const result = await db.execute(
    sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 hour'`,
  );
  return result.rowCount ?? 0;
}
