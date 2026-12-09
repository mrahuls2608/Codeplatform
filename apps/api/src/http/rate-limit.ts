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

type Window = { count: number; resetIn: number };

const windowStart = (seconds: number) =>
  sql`to_timestamp(floor(extract(epoch FROM now()) / ${seconds}) * ${seconds})`;

/**
 * Adds one to `key`'s current window and returns the new count. The database
 * clock decides the window, so every API process agrees.
 */
export async function hitRateLimit(
  db: Database,
  key: string,
  windowSeconds: number,
): Promise<Window> {
  const result = await db.execute<{ count: number; reset_in: number }>(sql`
    INSERT INTO rate_limits AS r (key, window_start, count)
    VALUES (${key}, ${windowStart(windowSeconds)}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = r.count + 1
    RETURNING
      r.count,
      ceil(extract(epoch FROM r.window_start) + ${windowSeconds} - extract(epoch FROM now()))::int
        AS reset_in
  `);
  const row = result.rows[0];
  if (!row) throw new Error('Rate limit query returned no row');
  return { count: Number(row.count), resetIn: Math.max(1, Number(row.reset_in)) };
}

/** Reads `key`'s current window without counting. Used for limits on failures only. */
export async function peekRateLimit(
  db: Database,
  key: string,
  windowSeconds: number,
): Promise<Window> {
  const result = await db.execute<{ count: number; reset_in: number }>(sql`
    SELECT
      coalesce(max(count), 0) AS count,
      ceil(extract(epoch FROM ${windowStart(windowSeconds)}) + ${windowSeconds} - extract(epoch FROM now()))::int
        AS reset_in
    FROM rate_limits
    WHERE key = ${key} AND window_start = ${windowStart(windowSeconds)}
  `);
  const row = result.rows[0];
  return { count: Number(row?.count ?? 0), resetIn: Math.max(1, Number(row?.reset_in ?? 1)) };
}

/** The 429 every limit returns, with the seconds until the window resets. */
export function tooManyRequests(resetIn: number): AppError {
  return new AppError('TOO_MANY_REQUESTS', undefined, {
    headers: { 'Retry-After': String(resetIn) },
  });
}

/**
 * Fixed-window rate limit stored in PostgreSQL (docs/tech-stack.md, section 4).
 */
export function rateLimit(db: Database, rule: RateLimitRule): RequestHandler {
  const keyOf = rule.keyOf ?? ((req: Request) => `ip:${req.ip ?? 'unknown'}`);

  return async (req, res, next) => {
    const { count, resetIn } = await hitRateLimit(
      db,
      `${rule.name}:${keyOf(req)}`,
      rule.windowSeconds,
    );
    res.set({
      'RateLimit-Limit': String(rule.limit),
      'RateLimit-Remaining': String(Math.max(0, rule.limit - count)),
      'RateLimit-Reset': String(resetIn),
    });
    if (count > rule.limit) throw tooManyRequests(resetIn);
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
