import { eq } from 'drizzle-orm';
import type { Database, Transaction } from '../../db/client.js';
import { attemptQuestions, integritySignals, type attempts } from '../../db/schema/index.js';

type Db = Database | Transaction;
type AttemptRow = typeof attempts.$inferSelect;

/** Tab switches and pastes, only during a running hiring test (HIRE-4). */
export async function recordSignals(
  db: Db,
  attempt: AttemptRow,
  signals: {
    kind: 'TAB_HIDDEN' | 'PASTE';
    questionId?: string | undefined;
    size?: number | undefined;
  }[],
) {
  if (attempt.kind !== 'HIRING' || signals.length === 0) return;
  const ids = new Set(
    (
      await db
        .select({ q: attemptQuestions.questionId })
        .from(attemptQuestions)
        .where(eq(attemptQuestions.attemptId, attempt.id))
    ).map((r) => r.q),
  );
  await db.insert(integritySignals).values(
    signals.map((s) => ({
      attemptId: attempt.id,
      questionId: s.questionId && ids.has(s.questionId) ? s.questionId : null,
      kind: s.kind,
      size: s.kind === 'PASTE' ? (s.size ?? null) : null,
    })),
  );
}
