import type { Database, Transaction } from '../../db/client.js';
import { auditLog } from '../../db/schema/index.js';

export type AuditEntryInput = {
  /** Null when done from the server command line. */
  actorId: string | null;
  /** `area.verb`, such as `user.ban`. */
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  details?: Record<string, unknown>;
};

/**
 * Records one admin or reviewer action (ADMIN-5). Call it in the same
 * transaction as the change, so a change is never saved without its entry.
 */
export async function recordAudit(db: Database | Transaction, entry: AuditEntryInput) {
  await db.insert(auditLog).values({ ...entry, details: entry.details ?? null });
}
