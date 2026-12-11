import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type ClaimedJob } from './api-client.js';

export const exampleJob: ClaimedJob = {
  submissionId: '0b9f6c43-2a39-4b7e-9a4e-5f7c1b1f2d3e',
  leaseToken: '7d3f1e2a-9c4b-4e6f-8a1d-2b3c4d5e6f70',
  attempt: 1,
  mode: 'SUBMIT',
  language: 'PYTHON',
  program: 'print(1)\n',
  sourceFile: 'main.py',
  marker: '@@CP-RESULT-0123456789abcdef@@',
  returns: 'int',
  compare: 'EXACT',
  timeLimitMs: 2000,
  memoryLimitMb: 256,
  questionId: '5a6b7c8d-1e2f-4a3b-9c4d-5e6f7a8b9c0d',
  revision: 3,
  samplesOnly: false,
  stopAtFirstFailure: true,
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
    const { api, fetch } = clientWith(Response.json({ ...exampleJob, extra: 1 }));
    await expect(api.claim()).resolves.toEqual({ ...exampleJob, extra: 1 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://api:4000/api/v1/internal/judge/claim');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${'t'.repeat(32)}`);
  });

  it('returns null when the queue is empty', async () => {
    const { api } = clientWith(new Response(null, { status: 204 }));
    await expect(api.claim()).resolves.toBeNull();
  });

  it('refuses a job in the wrong shape', async () => {
    const { api } = clientWith(Response.json({ ...exampleJob, sourceFile: '../etc/passwd' }));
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

describe('tests', () => {
  it('asks for the revision and returns the suite', async () => {
    const suite = {
      revision: 3,
      tests: [{ position: 1, isSample: true, stdin: '1\n', expected: 1 }],
    };
    const { api, fetch } = clientWith(Response.json(suite));
    await expect(api.tests(exampleJob.questionId, 3)).resolves.toEqual(suite);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(
      `http://api:4000/api/v1/internal/judge/questions/${exampleJob.questionId}/tests?revision=3`,
    );
    expect(init?.method).toBe('GET');
    expect(init?.body).toBeUndefined();
  });
});

describe('heartbeat, release and result', () => {
  it('send the lease token', async () => {
    for (const call of [
      (api: ReturnType<typeof createApiClient>) => api.heartbeat(exampleJob, 2),
      (api: ReturnType<typeof createApiClient>) => api.release(exampleJob, 'SANDBOX_FAILED'),
      (api: ReturnType<typeof createApiClient>) =>
        api.result(exampleJob, {
          verdict: 'ACCEPTED',
          timeMs: 1,
          memoryKb: 1,
          compileOutput: null,
          tests: [],
        }),
    ]) {
      const { api, fetch } = clientWith(new Response(null, { status: 204 }));
      await call(api);
      const [url, init] = fetch.mock.calls[0]!;
      expect(url).toMatch(
        new RegExp(
          `/api/v1/internal/judge/jobs/${exampleJob.submissionId}/(heartbeat|release|result)$`,
        ),
      );
      expect(JSON.parse(init?.body as string)).toMatchObject({ leaseToken: exampleJob.leaseToken });
    }
  });

  it('reports an old lease (409)', async () => {
    const { api } = clientWith(new Response(null, { status: 409 }));
    await expect(api.release(exampleJob, 'X')).rejects.toMatchObject({ status: 409 });
  });
});
