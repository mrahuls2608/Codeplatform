import { ConfigError, loadConfig } from './config.js';
import { createDatabase, type DatabaseHandle } from './db/client.js';
import { createSmtpMailer, type Mailer } from './email/mailer.js';
import { deleteExpiredRateLimits } from './http/rate-limit.js';
import { replayRatings } from './modules/ratings/index.js';
import { expireTransfers } from './modules/workspaces/index.js';
import { createLogger, type Logger } from './logger.js';
import {
  deleteExpiredSessions,
  deleteOldEmailTokens,
  deleteOldOAuthSignups,
} from './modules/auth/index.js';
import { deleteOldCandidates } from './modules/hiring/index.js';
import { razorpayGateway, settleOpenOrders, type PaymentGateway } from './modules/billing/index.js';
import { findProblems, finishExpiredAttempts, sendAlerts } from './modules/ops/index.js';
import {
  failExhaustedJobs,
  judge0Runner,
  parseLanguageIds,
  runHostedBackup,
  type HostedRunner,
} from './modules/submissions/index.js';

/** What some tasks need besides the database. */
export type TaskContext = {
  mailer?: Mailer;
  alertEmail?: string;
  backupsEnabled: boolean;
  /** Set when BACKUP_RUNNER_URL is. */
  hostedRunner?: HostedRunner;
  /** Set when the Razorpay settings are. */
  payments?: PaymentGateway;
};

export type ScheduledTask = {
  /** Unique name; also picks the advisory lock, so two copies never overlap. */
  name: string;
  everyMs: number;
  run: (database: DatabaseHandle, logger: Logger, context: TaskContext) => Promise<void>;
};

/** Modules add their scheduled work here (docs/architecture.md, section 10). */
export const scheduledTasks: readonly ScheduledTask[] = [
  {
    name: 'finish-expired-attempts',
    everyMs: 30 * 1000,
    run: async ({ db }, logger) => {
      const finished = await finishExpiredAttempts(db);
      if (finished > 0) logger.info({ finished }, 'Finished tests whose time ran out');
    },
  },
  {
    name: 'settle-open-orders',
    everyMs: 5 * 60 * 1000,
    run: async ({ db }, logger, context) => {
      const closed = await settleOpenOrders({ db, gateway: context.payments, logger });
      if (closed > 0) logger.info({ closed }, 'Closed unpaid orders past their time');
    },
  },
  {
    name: 'delete-old-candidates',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const deleted = await deleteOldCandidates(db);
      if (deleted > 0) logger.info({ deleted }, 'Deleted candidate data past its keep date');
    },
  },
  {
    name: 'send-to-hosted-backup',
    everyMs: 30 * 1000,
    run: async ({ db }, logger, context) => {
      if (!context.hostedRunner) return;
      await runHostedBackup(db, context.hostedRunner, logger);
    },
  },
  {
    name: 'check-alerts',
    everyMs: 60 * 1000,
    run: async ({ db }, logger, context) => {
      const problems = await findProblems(db, { backups: context.backupsEnabled });
      if (context.mailer && context.alertEmail) {
        await sendAlerts(db, context.mailer, context.alertEmail, problems, logger);
      } else {
        for (const p of problems) logger.warn({ alert: p.kind }, p.message);
      }
    },
  },
  {
    name: 'fail-exhausted-judge-jobs',
    everyMs: 10 * 1000,
    run: async ({ db }, logger) => {
      const failed = await failExhaustedJobs(db);
      if (failed > 0) logger.warn({ failed }, 'Saved JUDGE_ERROR for jobs that failed three times');
    },
  },
  {
    name: 'expire-transfers',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const expired = await expireTransfers(db);
      if (expired > 0) logger.info({ expired }, 'Expired ownership transfers');
    },
  },
  {
    // A rejudge can change a rated weekly contest; recalculate from there (section 6.4).
    name: 'replay-ratings',
    everyMs: 60 * 60 * 1000,
    run: async ({ db }, logger) => {
      const replayed = await replayRatings(db);
      if (replayed > 0) logger.info({ replayed }, 'Recalculated ratings after a rejudge');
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
  context: TaskContext = { backupsEnabled: false },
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
      await task.run(database, logger.child({ task: task.name }), context);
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
  const context: TaskContext = {
    backupsEnabled: config.backupsEnabled,
    ...(config.alertEmail && {
      alertEmail: config.alertEmail,
      mailer: createSmtpMailer({ url: config.smtpUrl, from: config.emailFrom }),
    }),
    ...(config.razorpay && { payments: razorpayGateway(config.razorpay) }),
    ...(config.backupRunner && {
      hostedRunner: judge0Runner({
        url: config.backupRunner.url,
        key: config.backupRunner.key,
        languageIds: parseLanguageIds(config.backupRunner.languages),
      }),
    }),
  };

  const timers = scheduledTasks.map((task) => {
    const tick = () => {
      runWithLock(task, database, logger, context).catch((error: unknown) => {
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
