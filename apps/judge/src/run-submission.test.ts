import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api-client.js';
import { createRunSubmission } from './run-submission.js';

describe('runSubmission (phase 0)', () => {
  it('gives the job back instead of inventing a verdict', async () => {
    const release = vi.fn<ApiClient['release']>(() => Promise.resolve());
    const api: ApiClient = { claim: vi.fn(), release };
    const job = {
      submissionId: '0b9f6c43-2a39-4b7e-9a4e-5f7c1b1f2d3e',
      leaseToken: '7d3f1e2a-9c4b-4e6f-8a1d-2b3c4d5e6f70',
    };
    await createRunSubmission(api, pino({ level: 'silent' }))(job);
    expect(release).toHaveBeenCalledWith(job, 'NOT_IMPLEMENTED');
  });
});
