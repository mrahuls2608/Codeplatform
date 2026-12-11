import type { components } from '@/lib/api-types';
import type { Tone } from '@/ui/badge';

export type Submission = components['schemas']['Submission'];
export type SubmissionSummary = components['schemas']['SubmissionSummary'];
export type Verdict = NonNullable<Submission['verdict']>;

export const verdictLabels: Record<Verdict, string> = {
  ACCEPTED: 'Accepted',
  WRONG_ANSWER: 'Wrong answer',
  TIME_LIMIT: 'Time limit exceeded',
  MEMORY_LIMIT: 'Memory limit exceeded',
  OUTPUT_LIMIT: 'Too much output',
  RUNTIME_ERROR: 'Runtime error',
  COMPILE_ERROR: 'Compile error',
  JUDGE_ERROR: 'Judge error',
};

export const verdictTones: Record<Verdict, Tone> = {
  ACCEPTED: 'success',
  WRONG_ANSWER: 'danger',
  TIME_LIMIT: 'warning',
  MEMORY_LIMIT: 'warning',
  OUTPUT_LIMIT: 'warning',
  RUNTIME_ERROR: 'danger',
  COMPILE_ERROR: 'danger',
  JUDGE_ERROR: 'neutral',
};

export function statusText(s: Pick<Submission, 'status' | 'verdict'>) {
  if (s.status === 'QUEUED') return 'Waiting for a judge…';
  if (s.status === 'RUNNING') return 'Running…';
  return s.verdict ? verdictLabels[s.verdict] : 'Done';
}
