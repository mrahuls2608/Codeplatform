import { ConfigError, loadConfig } from './config.js';
import { createDatabase, type DatabaseHandle } from './db/client.js';
import { deleteExpiredRateLimits } from './http/rate-limit.js';
import { createLogger, type Logger } from './logger.js';
import {
  deleteExpiredSessions,
  deleteOldEmailTokens,
  deleteOldOAuthSignups,
} from './modules/auth/index.js';
import { failExhaustedJobs } from './modules/submissions/index.js';

export type ScheduledTask = {
  /** Unique name; also picks the advisory lock, so two copies never overlap. */
  name: string;
  everyMs: number;
  run: (database: DatabaseHandle, logger: Logger) => Promise<void>;
};

/** Modules add their scheduled work here (docs/architecture.md, section 10). */
export const scheduledTasks: readonly ScheduledTask[] = [
  {
    name: 'fail-exhausted-judge-jobs',
    everyMs: 10 * 1000,
    run: async ({ db }, logger) => {
      const failed = await failExhaustedJobs(db);
      if (failed > 0) logger.warn({ failed }, 'Saved JUDGE_ERROR for jobs that failed three times');
    },
  },
  {
    name: 'delete-expired-rate-limits',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const removed = await deleteExpiredRateLimits(db);
      logger.info({ removed }, 'Deleted expired rate-limit windows');
    },
  },
  {
    name: 'delete-expired-sessions',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const removed = await deleteExpiredSessions(db);
      logger.info({ removed }, 'Deleted expired sessions');
    },
  },
  {
    name: 'delete-old-email-tokens',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const removed = await deleteOldEmailTokens(db);
      logger.info({ removed }, 'Deleted old email links');
    },
  },
  {
    name: 'delete-old-oauth-signups',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const removed = await deleteOldOAuthSignups(db);
      logger.info({ removed }, 'Deleted unfinished Google and GitHub sign-ups');
    },
  },
];

/**
 * Runs one task under a PostgreSQL advisory lock. If another process holds the
 * lock, this run is skipped. Returns whether the task ran.
 */
export async function runWithLock(
  task: ScheduledTask,
  database: DatabaseHandle,
  logger: Logger,
): Promise<boolean> {
  const client = await database.pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked',
      [task.name],
    );
    if (!rows[0]?.locked) {
      logger.debug({ task: task.name }, 'Skipped: another process holds the lock');
      return false;
    }
    try {
      await task.run(database, logger.child({ task: task.name }));
      return true;
    } finally {
      await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [task.name]);
    }
  } finally {
    client.release();
  }
}

function start(): void {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config).child({ process: 'tasks' });
  const database = createDatabase({ url: config.databaseUrl, max: 2 });

  const timers = scheduledTasks.map((task) => {
    const tick = () => {
      runWithLock(task, database, logger).catch((error: unknown) => {
        logger.error({ err: error, task: task.name }, 'Scheduled task failed');
      });
    };
    tick();
    return setInterval(tick, task.everyMs);
  });
  logger.info({ tasks: scheduledTasks.map((t) => t.name) }, 'Scheduled tasks started');

  const stop = (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'Stopping scheduled tasks');
    timers.forEach(clearInterval);
    database.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (import.meta.main) start();
