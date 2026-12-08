import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api-client.js';

const job = {
  submissionId: '0b9f6c43-2a39-4b7e-9a4e-5f7c1b1f2d3e',
  leaseToken: '7d3f1e2a-9c4b-4e6f-8a1d-2b3c4d5e6f70',
};

function clientWith(response: Response | Error) {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  const api = createApiClient({ baseUrl: 'http://api:4000', token: 't'.repeat(32), fetch });
  return { api, fetch };
}

describe('claim', () => {
  it('sends the judge token and returns the job', async () => {
    const { api, fetch } = clientWith(Response.json({ ...job, extra: 1 }));
    await expect(api.claim()).resolves.toEqual({ ...job, extra: 1 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://api:4000/internal/judge/claim');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${'t'.repeat(32)}`);
  });

  it('returns null when the queue is empty', async () => {
    const { api } = clientWith(new Response(null, { status: 204 }));
    await expect(api.claim()).resolves.toBeNull();
  });

  it('refuses a job in the wrong shape', async () => {
    const { api } = clientWith(Response.json({ submissionId: 'nope' }));
    await expect(api.claim()).rejects.toThrow('wrong shape');
  });

  it('reports the status of a failed call', async () => {
    const { api } = clientWith(new Response('no', { status: 401 }));
    await expect(api.claim()).rejects.toMatchObject({ name: 'ApiError', status: 401 });
  });

  it('turns a network failure into an ApiError without the token', async () => {
    const { api } = clientWith(new TypeError('fetch failed'));
    const error = await api.claim().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as Error).message).toContain('fetch failed');
    expect((error as Error).message).not.toContain('t'.repeat(32));
  });
});

describe('release', () => {
  it('sends the lease token and the reason', async () => {
    const { api, fetch } = clientWith(new Response(null, { status: 204 }));
    await api.release(job, 'SANDBOX_FAILED');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`http://api:4000/internal/judge/jobs/${job.submissionId}/release`);
    expect(JSON.parse(init?.body as string)).toEqual({
      leaseToken: job.leaseToken,
      reason: 'SANDBOX_FAILED',
    });
  });

  it('reports an old lease (409)', async () => {
    const { api } = clientWith(new Response(null, { status: 409 }));
    await expect(api.release(job, 'X')).rejects.toMatchObject({ status: 409 });
  });
});
