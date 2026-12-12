import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { attempts, eventQuestions, events } from '../../db/schema/index.js';
import { AppError } from '../../http/errors.js';

/**
 * A contest entry accepts Submits for its own questions from the start up to,
 * but not including, the end (CON-9). The time is the server's, now.
 */
export async function openContestEntry(
  db: Database,
  attemptId: string,
  questionId: string,
  now = new Date(),
) {
  const [row] = await db
    .select({
      status: events.status,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      eventId: events.id,
    })
    .from(attempts)
    .innerJoin(events, eq(events.id, attempts.eventId))
    .where(eq(attempts.id, attemptId));
  if (row?.status !== 'PUBLISHED') throw new AppError('NOT_FOUND', "This attempt doesn't exist.");
  if (now < row.startsAt)
    throw new AppError('EVENT_NOT_STARTED', 'The contest hasn’t started yet.');
  if (now >= row.endsAt) throw new AppError('EVENT_ENDED', 'The contest has ended.');
  const inContest = await db.$count(
    eventQuestions,
    and(eq(eventQuestions.eventId, row.eventId), eq(eventQuestions.questionId, questionId)),
  );
  if (inContest === 0) throw new AppError('NOT_FOUND', 'This question is not in the contest.');
}
