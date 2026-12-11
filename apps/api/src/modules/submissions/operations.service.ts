import { and, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { systemPatchSchema, systemSchema } from '../../contracts/system.js';
import type { Database, Transaction } from '../../db/client.js';
import {
  backupReports,
  judgeJobs,
  judges,
  questions,
  submissions,
  submissionTests,
} from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';
import { recordAudit } from '../admin/index.js';
import { openAlerts } from '../ops/index.js';
import type { SessionUser } from '../auth/index.js';
import { priorities } from './submissions.service.js';

/**
 * Puts judged submits back in the queue on the question's current revision (ADMIN-3).
 * Received times stay, so solves, scores and ranks keep their original times.
 */
async function requeue(tx: Transaction, ids: string[]) {
  if (ids.length === 0) return 0;
  const rows = await tx
    .update(submissions)
    .set({
      status: 'QUEUED',
      verdict: null,
      testsPassed: 0,
      timeMs: null,
      memoryKb: null,
      compileOutput: null,
      judgedAt: null,
      judgeNote: 'Rejudged',
      revision: sql`(SELECT revision FROM questions WHERE id = ${submissions.questionId})`,
    })
    .where(inArray(submissions.id, ids))
    .returning({ id: submissions.id, purpose: submissions.purpose });
  await tx.delete(submissionTests).where(inArray(submissionTests.submissionId, ids));
  await tx
    .insert(judgeJobs)
    .values(rows.map((r) => ({ submissionId: r.id, priority: priorities[r.purpose] + 1 })))
    .onConflictDoNothing();
  return rows.length;
}

export async function rejudgeQuestion(
  db: Database,
  admin: SessionUser,
  questionId: string,
  reason: string,
) {
  return db.transaction(async (tx) => {
    const [q] = await tx.select().from(questions).where(eq(questions.id, questionId));
    if (!q) throw new AppError('NOT_FOUND', "This question doesn't exist.");
    const done = await tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(
        and(
          eq(submissions.questionId, questionId),
          eq(submissions.mode, 'SUBMIT'),
          eq(submissions.status, 'DONE'),
        ),
      );
    const queued = await requeue(
      tx,
      done.map((d) => d.id),
    );
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'question.rejudge',
      targetType: 'question',
      targetId: questionId,
      reason,
      details: { title: q.title, submissions: queued },
    });
    return { queued };
  });
}

export async function rejudgeSubmission(
  db: Database,
  admin: SessionUser,
  submissionId: string,
  reason: string,
) {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(submissions).where(eq(submissions.id, submissionId));
    if (!s) throw new AppError('NOT_FOUND', "This submission doesn't exist.");
    if (s.status !== 'DONE') throw new AppError('NOT_ALLOWED', 'It hasn’t been judged yet.');
    const queued = await requeue(tx, [s.id]);
    await recordAudit(tx, {
      actorId: admin.id,
      action: 'submission.rejudge',
      targetType: 'submission',
      targetId: s.id,
      reason,
      details: { questionId: s.questionId, verdict: s.verdict },
    });
    return { queued };
  });
}

/** Judges, the queue and recent errors (ADMIN-4). */
export async function systemStatus(
  db: Database,
  backupsEnabled = false,
): Promise<z.infer<typeof systemSchema>> {
  const [judgeRows, queue, lastHour, errors, reports, open] = await Promise.all([
    db
      .select({
        id: judges.id,
        enabled: judges.enabled,
        slots: judges.slots,
        lastSeenAt: judges.lastSeenAt,
        online: sql<boolean>`coalesce(${judges.lastSeenAt} > now() - interval '60 seconds', false)`,
      })
      .from(judges)
      .orderBy(judges.id),
    db.execute<{ waiting: number; running: number; oldest: number | null }>(sql`
      SELECT
        count(*) FILTER (WHERE lease_expires_at IS NULL OR lease_expires_at < now())::int AS waiting,
        count(*) FILTER (WHERE lease_expires_at >= now())::int AS running,
        extract(epoch FROM now() - min(created_at) FILTER (
          WHERE lease_expires_at IS NULL OR lease_expires_at < now()))::int AS oldest
      FROM judge_jobs`),
    db.execute<{ judged: number; errors: number }>(sql`
      SELECT count(*)::int AS judged,
             count(*) FILTER (WHERE verdict = 'JUDGE_ERROR')::int AS errors
      FROM submissions WHERE judged_at > now() - interval '1 hour'`),
    db
      .select({
        submissionId: submissions.id,
        questionTitle: questions.title,
        judgedAt: submissions.judgedAt,
        note: submissions.judgeNote,
      })
      .from(submissions)
      .innerJoin(questions, eq(questions.id, submissions.questionId))
      .where(
        and(
          eq(submissions.verdict, 'JUDGE_ERROR'),
          sql`${submissions.judgedAt} > now() - interval '7 days'`,
        ),
      )
      .orderBy(sql`${submissions.judgedAt} DESC`)
      .limit(20),
    db.select().from(backupReports),
    openAlerts(db),
  ]);
  const report = (kind: 'BASE' | 'WAL' | 'DISK') => reports.find((r) => r.kind === kind);
  const q = queue.rows[0];
  const h = lastHour.rows[0];
  return {
    judges: judgeRows.map((j) => ({ ...j, lastSeenAt: j.lastSeenAt?.toISOString() ?? null })),
    queue: {
      waiting: q?.waiting ?? 0,
      running: q?.running ?? 0,
      oldestWaitSeconds: q?.oldest ?? null,
    },
    lastHour: { judged: h?.judged ?? 0, judgeErrors: h?.errors ?? 0 },
    backups: {
      enabled: backupsEnabled,
      fullCopyAt: report('BASE')?.reportedAt.toISOString() ?? null,
      logSentAt: report('WAL')?.reportedAt.toISOString() ?? null,
      diskPercent: report('DISK')?.value ?? null,
    },
    alerts: open.map((a) => ({
      kind: a.kind,
      message: a.message,
      openedAt: a.openedAt.toISOString(),
    })),
    recentErrors: errors.map((e) => ({ ...e, judgedAt: e.judgedAt?.toISOString() ?? null })),
  };
}

/** Turns a judge on or off. A turned-off judge's token stops working at once. */
export async function changeSystem(
  db: Database,
  admin: SessionUser,
  body: z.infer<typeof systemPatchSchema>,
  backupsEnabled = false,
) {
  await db.transaction(async (tx) => {
    const [judge] = await tx
      .update(judges)
      .set({ enabled: body.enabled })
      .where(eq(judges.id, body.judgeId))
      .returning();
    if (!judge) throw new AppError('NOT_FOUND', 'No judge has this name.');
    await recordAudit(tx, {
      actorId: admin.id,
      action: body.enabled ? 'judge.enable' : 'judge.disable',
      targetType: 'judge',
      targetId: judge.id,
      reason: body.reason,
    });
  });
  return systemStatus(db, backupsEnabled);
}
