import { z } from 'zod';

export const rejudgeResultSchema = z
  .object({ queued: z.number().int() })
  .meta({ id: 'RejudgeResult' });

export const submissionIdOnlySchema = z.object({ id: z.uuid() });

export const systemSchema = z
  .object({
    judges: z.array(
      z.object({
        id: z.string(),
        enabled: z.boolean(),
        slots: z.number().int(),
        lastSeenAt: z.iso.datetime().nullable(),
        /** Asked for work in the last 60 seconds (AC-ADMIN-4.1). */
        online: z.boolean(),
      }),
    ),
    queue: z.object({
      waiting: z.number().int(),
      running: z.number().int(),
      /** How long the oldest waiting job has waited. */
      oldestWaitSeconds: z.number().int().nullable(),
    }),
    lastHour: z.object({ judged: z.number().int(), judgeErrors: z.number().int() }),
    /** Newest backup reports (deploy/backup); null until the first one. */
    backups: z.object({
      enabled: z.boolean(),
      fullCopyAt: z.iso.datetime().nullable(),
      logSentAt: z.iso.datetime().nullable(),
      diskPercent: z.number().int().nullable(),
    }),
    /** Problems right now; each is emailed to ALERT_EMAIL (docs/architecture.md, section 12). */
    alerts: z.array(
      z.object({ kind: z.string(), message: z.string(), openedAt: z.iso.datetime() }),
    ),
    recentErrors: z.array(
      z.object({
        submissionId: z.uuid(),
        questionTitle: z.string(),
        judgedAt: z.iso.datetime().nullable(),
        note: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'System' });

export const systemPatchSchema = z
  .strictObject({
    judgeId: z.string().min(1).max(64),
    enabled: z.boolean(),
    reason: z.string().trim().min(3, 'Say why, for the audit log.').max(500),
  })
  .meta({ id: 'SystemPatch' });
