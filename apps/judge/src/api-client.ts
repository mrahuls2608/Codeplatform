import { z } from 'zod';

/**
 * The judge's view of the API's judge endpoints (docs/api-spec.md, section 14).
 * The judge keeps its own schemas: it never imports the API's code (D-19).
 */

/** A claimed job. Phase 1 adds the program, limits and test revision. */
export const claimedJobSchema = z.looseObject({
  submissionId: z.uuid(),
  leaseToken: z.uuid(),
});

export type ClaimedJob = z.infer<typeof claimedJobSchema>;

export type ApiClient = {
  /** Claims the next job, or returns null when the queue is empty (204). */
  claim(): Promise<ClaimedJob | null>;
  /** Gives a job back so it is retried, for example after a sandbox failure. */
  release(job: ClaimedJob, reason: string): Promise<void>;
};

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type Options = {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export function createApiClient({
  baseUrl,
  token,
  timeoutMs = 10_000,
  fetch: fetchImpl = fetch,
}: Options): ApiClient {
  async function post(path: string, body: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ApiError(`POST ${path} failed: ${reason}`);
    }
    return response;
  }

  async function failure(path: string, response: Response): Promise<ApiError> {
    await response.body?.cancel();
    return new ApiError(`POST ${path} returned ${response.status}`, response.status);
  }

  return {
    async claim() {
      const path = '/internal/judge/claim';
      const response = await post(path, {});
      if (response.status === 204) return null;
      if (!response.ok) throw await failure(path, response);
      const parsed = claimedJobSchema.safeParse(await response.json().catch(() => undefined));
      if (!parsed.success) throw new ApiError(`POST ${path} returned a job in the wrong shape`);
      return parsed.data;
    },

    async release(job, reason) {
      const path = `/internal/judge/jobs/${encodeURIComponent(job.submissionId)}/release`;
      const response = await post(path, { leaseToken: job.leaseToken, reason });
      if (!response.ok) throw await failure(path, response);
      await response.body?.cancel();
    },
  };
}
