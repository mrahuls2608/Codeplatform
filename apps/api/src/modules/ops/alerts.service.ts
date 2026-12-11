import { and, isNull, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { alerts, attempts, backupReports } from '../../db/schema/index.js';
import type { Mailer } from '../../email/mailer.js';
import type { Logger } from '../../logger.js';

/** Something an admin should hear about (docs/architecture.md, section 12). */
export type Problem = { kind: string; message: string };

export const alertRules = {
  /** A job waiting this long means the judges can't keep up. */
  queueWaitSeconds: 60,
  /** No enabled judge asked for work in this long. */
  judgeSilentSeconds: 120,
  /** The log must reach storage outside the server this often. */
  logAgeMinutes: 30,
  /** A full copy is made daily; this leaves room for a slow one. */
  baseAgeHours: 26,
  diskPercent: 80,
  /** An open alert is sent again after this long. */
  repeatMinutes: 60,
} as const;

/** The problems right now. Backups are only checked when the server is set to make them. */
export async function findProblems(
  db: Database,
  options: { backups: boolean },
): Promise<Problem[]> {
  const r = alertRules;
  const [queue, judges, reports] = await Promise.all([
    db.execute<{ oldest: number | null }>(sql`
      SELECT extract(epoch FROM now() - min(created_at))::int AS oldest
      FROM judge_jobs WHERE lease_expires_at IS NULL OR lease_expires_at < now()`),
    db.execute<{ silent: number | null; enabled: number }>(sql`
      SELECT extract(epoch FROM now() - max(last_seen_at))::int AS silent,
             count(*)::int AS enabled
      FROM judges WHERE enabled AND id <> 'hosted-backup'`),
    db.select().from(backupReports),
  ]);
  const problems: Problem[] = [];

  const oldest = queue.rows[0]?.oldest ?? null;
  if (oldest !== null && oldest > r.queueWaitSeconds)
    problems.push({
      kind: 'QUEUE_WAIT',
      message: `A submission has waited ${oldest} s for a judge (limit ${r.queueWaitSeconds} s).`,
    });

  const j = judges.rows[0];
  if (j && j.enabled > 0 && (j.silent === null || j.silent > r.judgeSilentSeconds))
    problems.push({
      kind: 'NO_JUDGE',
      message:
        j.silent === null
          ? 'No judge has ever asked for work.'
          : `No judge has asked for work for ${Math.round(j.silent / 60)} minutes.`,
    });

  if (options.backups) {
    const by = new Map(reports.map((x) => [x.kind, x]));
    const minutesAgo = (d: Date) => Math.round((Date.now() - d.getTime()) / 60_000);
    const log = by.get('WAL');
    if (!log || minutesAgo(log.reportedAt) > r.logAgeMinutes)
      problems.push({
        kind: 'BACKUP_LOG_OLD',
        message: log
          ? `The database log last reached backup storage ${minutesAgo(log.reportedAt)} minutes ago.`
          : 'The database log has never reached backup storage.',
      });
    const base = by.get('BASE');
    if (!base || minutesAgo(base.reportedAt) > r.baseAgeHours * 60)
      problems.push({
        kind: 'BACKUP_BASE_OLD',
        message: base
          ? `The newest full backup is ${Math.round(minutesAgo(base.reportedAt) / 60)} hours old.`
          : 'No full backup has been made yet.',
      });
    const disk = by.get('DISK');
    if (disk?.value != null && disk.value > r.diskPercent)
      problems.push({
        kind: 'DISK_FULL',
        message: `The app server's disk is ${disk.value}% full (limit ${r.diskPercent}%).`,
      });
  }
  return problems;
}

/**
 * Opens, repeats and closes alerts, and emails `to` about each change. Returns
 * how many emails were sent.
 */
export async function sendAlerts(
  db: Database,
  mailer: Mailer,
  to: string,
  problems: Problem[],
  logger: Logger,
): Promise<number> {
  const open = await db.select().from(alerts).where(isNull(alerts.closedAt));
  const openKinds = new Map(open.map((a) => [a.kind, a]));
  const now = Date.now();
  let sent = 0;

  const mail = async (subject: string, text: string) => {
    try {
      await mailer.send({
        to,
        subject: `[CodePlatform] ${subject}`,
        text: `${text}\n\nSee the admin System page for details.`,
        html: `<p>${escape(text)}</p><p>See the admin System page for details.</p>`,
      });
      sent += 1;
      return true;
    } catch (error) {
      logger.error({ err: error }, 'Could not send an alert email');
      return false;
    }
  };

  for (const p of problems) {
    const existing = openKinds.get(p.kind);
    const due =
      !existing?.lastSentAt ||
      now - existing.lastSentAt.getTime() >= alertRules.repeatMinutes * 60_000;
    if (!due) continue;
    const ok = await mail(existing ? `Still: ${p.message}` : p.message, p.message);
    await db
      .insert(alerts)
      .values({ kind: p.kind, message: p.message, lastSentAt: ok ? new Date() : null })
      .onConflictDoUpdate({
        target: alerts.kind,
        set: {
          message: p.message,
          ...(ok && { lastSentAt: new Date() }),
          ...(!existing && { openedAt: new Date(), closedAt: null }),
        },
      });
    logger.warn({ alert: p.kind }, p.message);
  }

  const current = new Set(problems.map((p) => p.kind));
  for (const a of open) {
    if (current.has(a.kind)) continue;
    await mail(`Resolved: ${a.message}`, `Resolved: ${a.message}`);
    await db
      .update(alerts)
      .set({ closedAt: new Date() })
      .where(and(sql`${alerts.kind} = ${a.kind}`, isNull(alerts.closedAt)));
    logger.info({ alert: a.kind }, 'Alert resolved');
  }
  return sent;
}

/** Open alerts, for the admin System page. */
export async function openAlerts(db: Database) {
  return db.select().from(alerts).where(isNull(alerts.closedAt)).orderBy(alerts.openedAt);
}

/** Finishes every test whose time ran out (every 30 s; docs/architecture.md, section 7). */
export async function finishExpiredAttempts(db: Database): Promise<number> {
  const rows = await db
    .update(attempts)
    .set({ finishedAt: attempts.deadlineAt })
    .where(and(isNull(attempts.finishedAt), sql`${attempts.deadlineAt} <= now()`))
    .returning({ id: attempts.id });
  return rows.length;
}

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
