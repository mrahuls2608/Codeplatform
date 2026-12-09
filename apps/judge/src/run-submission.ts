import type { ApiClient, ClaimedJob } from './api-client.js';
import type { Logger } from './logger.js';

/**
 * Compiling, running and judging arrive in phase 1 (docs/implementation-plan.md).
 * Until then the judge gives every job back, so the API can retry it or mark it
 * JUDGE_ERROR after three attempts. It never pretends to have judged anything.
 */
export function createRunSubmission(api: ApiClient, logger: Logger) {
  return async function runSubmission(job: ClaimedJob): Promise<void> {
    logger.warn({ submissionId: job.submissionId }, 'Judging is not built yet; releasing the job');
    await api.release(job, 'NOT_IMPLEMENTED');
  };
}
