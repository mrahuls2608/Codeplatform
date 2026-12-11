import type { components } from '@/lib/api-types';

export type Attempt = components['schemas']['Attempt'];
export type AttemptQuestion = components['schemas']['AttemptQuestion'];
export type MockSettings = components['schemas']['MockSettings'];
export type MockCheck = components['schemas']['MockCheck'];
export type MockSummary = components['schemas']['MockSummary'];
export type MockReport = components['schemas']['MockReport'];

/** "1:05:09" or "4:09" for a countdown. */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "1 h 5 min", "12 min" or "40 s", for reports. */
export function spent(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.round(totalSeconds / 60);
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h} h ${minutes % 60} min` : `${minutes} min`;
}

/** Score as a whole percent; 0 when nothing could be scored. */
export const percent = (score: number, max: number) =>
  max > 0 ? Math.round((score / max) * 100) : 0;

/** Still running: not finished and before its deadline. */
export const isRunning = (m: Pick<MockSummary, 'finishedAt' | 'deadlineAt'>, now = Date.now()) =>
  m.finishedAt === null && new Date(m.deadlineAt).getTime() > now;

/** Short name for a question in the test's navigation. */
export function questionName(q: AttemptQuestion): string {
  return q.coding?.title ?? q.mcq?.title ?? `Question ${q.position}`;
}

/** Answered: an MCQ with a choice saved. Coding questions count once a Submit is sent. */
export function isAnswered(attempt: Attempt, q: AttemptQuestion, submitted: Set<string>) {
  if (q.mcq) return attempt.answers.some((a) => a.questionId === q.mcq!.id && a.chosen.length > 0);
  return q.coding !== null && submitted.has(q.coding.id);
}
