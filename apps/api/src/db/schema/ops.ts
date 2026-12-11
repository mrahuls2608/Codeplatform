import { check, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const backupKinds = ['BASE', 'WAL', 'DISK'] as const;

/**
 * The newest report of each kind from the backup containers
 * (apps/api/deploy/backup): a full copy made, the log copied off the server,
 * and how full the disk is. One row per kind, replaced each time.
 */
export const backupReports = pgTable(
  'backup_reports',
  {
    kind: text({ enum: backupKinds }).primaryKey(),
    reportedAt: timestamp({ withTimezone: true }).notNull(),
    /** DISK: percent used. */
    value: integer(),
    detail: text(),
  },
  (t) => [check('backup_reports_kind_check', sql`${t.kind} IN ('BASE','WAL','DISK')`)],
);

/**
 * Alerts that are open now or were sent recently (docs/architecture.md,
 * section 12). An open alert is emailed again at most once an hour.
 */
export const alerts = pgTable('alerts', {
  kind: text().primaryKey(),
  message: text().notNull(),
  openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastSentAt: timestamp({ withTimezone: true }),
  closedAt: timestamp({ withTimezone: true }),
});
