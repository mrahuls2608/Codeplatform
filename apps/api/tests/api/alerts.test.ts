import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { alerts, attempts, backupReports, judges, users } from '../../src/db/schema/index.js';
import { createMemoryMailer } from '../../src/email/mailer.js';
import { findProblems, finishExpiredAttempts, sendAlerts } from '../../src/modules/ops/index.js';
import { addJudge } from '../../src/modules/submissions/index.js';
import { silentLogger, useOwnTestDatabase } from '../support/test-app.js';

const kinds = (list: { kind: string }[]) => list.map((p) => p.kind).sort();

describe('alerts and backup reports (docs/architecture.md, section 12)', () => {
  // Its own database: the checks read the whole judge table and queue.
  const database = useOwnTestDatabase();
  const db = () => database.db;
  const ago = (seconds: number) => sql`now() - make_interval(secs => ${seconds})`;

  test('a quiet system with backups off has no problems', async () => {
    expect(await findProblems(db(), { backups: false })).toEqual([]);
  });

  test('backups: missing reports, an old log, an old full copy and a full disk', async () => {
    expect(kinds(await findProblems(db(), { backups: true }))).toEqual([
      'BACKUP_BASE_OLD',
      'BACKUP_LOG_OLD',
    ]);

    await db()
      .insert(backupReports)
      .values([
        { kind: 'WAL', reportedAt: new Date(Date.now() - 31 * 60_000) },
        { kind: 'BASE', reportedAt: new Date(Date.now() - 27 * 3600_000) },
        { kind: 'DISK', reportedAt: new Date(), value: 85 },
      ]);
    const problems = await findProblems(db(), { backups: true });
    expect(kinds(problems)).toEqual(['BACKUP_BASE_OLD', 'BACKUP_LOG_OLD', 'DISK_FULL']);
    expect(problems.find((p) => p.kind === 'DISK_FULL')?.message).toContain('85%');
    expect(problems.find((p) => p.kind === 'BACKUP_LOG_OLD')?.message).toContain('31 minutes');

    await db().update(backupReports).set({ reportedAt: new Date(), value: 40 });
    expect(await findProblems(db(), { backups: true })).toEqual([]);
  });

  test('a silent judge and a job waiting over a minute', async () => {
    await addJudge(db(), 'judge-alerts', 1);
    expect(kinds(await findProblems(db(), { backups: false }))).toEqual(['NO_JUDGE']);

    await db()
      .update(judges)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(judges.id, 'judge-alerts'));
    expect(await findProblems(db(), { backups: false })).toEqual([]);

    await db()
      .update(judges)
      .set({ lastSeenAt: ago(180) })
      .where(eq(judges.id, 'judge-alerts'));
    const [silent] = await findProblems(db(), { backups: false });
    expect(silent?.message).toBe('No judge has asked for work for 3 minutes.');

    // A turned-off judge isn't expected to ask.
    await db().update(judges).set({ enabled: false }).where(eq(judges.id, 'judge-alerts'));
    expect(await findProblems(db(), { backups: false })).toEqual([]);
  });

  test('alerts are emailed once, repeated hourly, and resolved', async () => {
    const mailer = createMemoryMailer();
    const problem = { kind: 'DISK_FULL', message: "The app server's disk is 91% full." };

    expect(await sendAlerts(db(), mailer, 'ops@example.com', [problem], silentLogger)).toBe(1);
    expect(mailer.sent[0]).toMatchObject({
      to: 'ops@example.com',
      subject: "[CodePlatform] The app server's disk is 91% full.",
    });

    // Still open a minute later: no second email.
    expect(await sendAlerts(db(), mailer, 'ops@example.com', [problem], silentLogger)).toBe(0);

    // An hour later it's sent again, as "Still".
    await db()
      .update(alerts)
      .set({ lastSentAt: new Date(Date.now() - 61 * 60_000) });
    await sendAlerts(db(), mailer, 'ops@example.com', [problem], silentLogger);
    expect(mailer.sent[1]?.subject).toBe(
      "[CodePlatform] Still: The app server's disk is 91% full.",
    );

    // Gone: one "Resolved" email, and the alert is closed.
    await sendAlerts(db(), mailer, 'ops@example.com', [], silentLogger);
    expect(mailer.sent[2]?.subject).toBe(
      "[CodePlatform] Resolved: The app server's disk is 91% full.",
    );
    const [row] = await db().select().from(alerts).where(eq(alerts.kind, 'DISK_FULL'));
    expect(row?.closedAt).not.toBeNull();
    expect(await sendAlerts(db(), mailer, 'ops@example.com', [], silentLogger)).toBe(0);

    // It can open again later.
    await sendAlerts(db(), mailer, 'ops@example.com', [problem], silentLogger);
    const [again] = await db().select().from(alerts).where(eq(alerts.kind, 'DISK_FULL'));
    expect(again?.closedAt).toBeNull();
    expect(mailer.sent).toHaveLength(4);
  });

  test('a failed email is tried again on the next run', async () => {
    const mailer = createMemoryMailer();
    const failing = { ...mailer, send: () => Promise.reject(new Error('SMTP down')) };
    const problem = { kind: 'QUEUE_WAIT', message: 'A submission has waited 90 s.' };
    expect(await sendAlerts(db(), failing, 'ops@example.com', [problem], silentLogger)).toBe(0);
    expect(await sendAlerts(db(), mailer, 'ops@example.com', [problem], silentLogger)).toBe(1);
  });

  test('tests whose time ran out are finished at their deadline', async () => {
    const [user] = await db()
      .insert(users)
      .values({ username: `t${randomUUID().slice(0, 8)}`, passwordHash: null })
      .returning();
    const deadline = new Date(Date.now() - 5_000);
    const [late] = await db()
      .insert(attempts)
      .values({
        userId: user!.id,
        kind: 'MOCK',
        startedAt: new Date(Date.now() - 3600_000),
        deadlineAt: deadline,
        settings: { minutes: 15, codingCount: 0, mcqCount: 1, difficulty: null, topics: [] },
      })
      .returning();
    expect(await finishExpiredAttempts(db())).toBe(1);
    const [row] = await db().select().from(attempts).where(eq(attempts.id, late!.id));
    expect(row?.finishedAt?.getTime()).toBe(deadline.getTime());
    expect(await finishExpiredAttempts(db())).toBe(0);
  });
});
