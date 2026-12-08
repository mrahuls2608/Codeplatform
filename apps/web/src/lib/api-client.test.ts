import { describe, expect, test, vi } from 'vitest';
import { ApiError, createApiClient } from './api-client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('API client', () => {
  test('returns the typed body on success', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(200, { status: 'ok' }));
    const api = createApiClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    const body = await api.get('/healthz');

    expect(body.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/healthz',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  test('turns the standard error body into an ApiError', async () => {
    const api = createApiClient({
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        json(400, {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Check the highlighted fields.',
            fields: { title: 'Enter a title.' },
            requestId: 'req_123',
          },
        }),
      ),
    });

    const error = await api.get('/readyz').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      fields: { title: 'Enter a title.' },
      requestId: 'req_123',
    });
  });

  test('reports a network failure as NETWORK_ERROR', async () => {
    const api = createApiClient({
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed')),
    });
    await expect(api.get('/healthz')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  test('reports a reply that is not JSON as BAD_RESPONSE', async () => {
    const api = createApiClient({
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('<html>502</html>', { status: 502 })),
    });
    await expect(api.get('/healthz')).rejects.toMatchObject({ code: 'BAD_RESPONSE', status: 502 });
  });

  test('reports JSON without the error shape as BAD_RESPONSE', async () => {
    const api = createApiClient({
      fetch: vi.fn<typeof fetch>().mockResolvedValue(json(500, { oops: true })),
    });
    await expect(api.get('/healthz')).rejects.toMatchObject({ code: 'BAD_RESPONSE', status: 500 });
  });
});
