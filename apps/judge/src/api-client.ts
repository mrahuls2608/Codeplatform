import { z } from 'zod';

/**
 * The judge's view of the API's judge endpoints (docs/api-spec.md, section 14).
 * The judge keeps its own schemas: it never imports the API's code (D-19).
 */

const languageSchema = z.enum(['C', 'CPP', 'JAVA', 'PYTHON', 'JAVASCRIPT', 'TYPESCRIPT']);
export const verdictSchema = z.enum([
  'ACCEPTED',
  'WRONG_ANSWER',
  'TIME_LIMIT',
  'MEMORY_LIMIT',
  'OUTPUT_LIMIT',
  'RUNTIME_ERROR',
  'COMPILE_ERROR',
  'JUDGE_ERROR',
]);
export type Verdict = z.infer<typeof verdictSchema>;

/** A claimed job: the full program and everything needed to judge it. */
export const claimedJobSchema = z.looseObject({
  submissionId: z.uuid(),
  leaseToken: z.uuid(),
  attempt: z.number().int(),
  mode: z.enum(['RUN', 'SUBMIT']),
  language: languageSchema,
  program: z.string(),
  sourceFile: z.string().regex(/^[A-Za-z]+\.[a-z]+$/),
  marker: z.string().min(16),
  returns: z.string(),
  compare: z.enum(['EXACT', 'UNORDERED']),
  timeLimitMs: z.number().int().min(100).max(60_000),
  memoryLimitMb: z.number().int().min(16).max(4096),
  questionId: z.uuid(),
  revision: z.number().int(),
  samplesOnly: z.boolean(),
  stopAtFirstFailure: z.boolean(),
});
export type ClaimedJob = z.infer<typeof claimedJobSchema>;

export const testsSchema = z.looseObject({
  revision: z.number().int(),
  tests: z.array(
    z.looseObject({
      position: z.number().int(),
      isSample: z.boolean(),
      stdin: z.string(),
      expected: z.unknown(),
    }),
  ),
});
export type TestSuite = z.infer<typeof testsSchema>;

export type TestResult = {
  position: number;
  verdict: Verdict;
  timeMs: number | null;
  memoryKb: number | null;
  /** Samples only. */
  returned?: unknown;
  printed?: string | null;
  errorText?: string | null;
};

export type JobResult = {
  verdict: Verdict;
  timeMs: number | null;
  memoryKb: number | null;
  compileOutput: string | null;
  tests: TestResult[];
};

export type ApiClient = {
  /** Claims the next job, or returns null when the queue is empty (204). */
  claim(): Promise<ClaimedJob | null>;
  /** The question's tests at this revision. Throws ApiError 409 if they changed. */
  tests(questionId: string, revision: number): Promise<TestSuite>;
  /** Extends the lease and saves progress. Throws ApiError 409 when the lease is lost. */
  heartbeat(job: ClaimedJob, testsPassed: number): Promise<void>;
  /** Gives a job back so it is retried, for example after a sandbox failure. */
  release(job: ClaimedJob, reason: string): Promise<void>;
  /** Saves the verdict. */
  result(job: ClaimedJob, result: JobResult): Promise<void>;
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

const prefix = '/api/v1/internal/judge';

export function createApiClient({
  baseUrl,
  token,
  timeoutMs = 10_000,
  fetch: fetchImpl = fetch,
}: Options): ApiClient {
  async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> {
    try {
      const init: RequestInit = {
        method,
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      };
      if (body !== undefined) {
        init.headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
        init.body = JSON.stringify(body);
      }
      return await fetchImpl(`${baseUrl}${prefix}${path}`, init);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ApiError(`${method} ${path} failed: ${reason}`);
    }
  }

  async function expectOk(method: string, path: string, response: Response): Promise<void> {
    if (response.ok) return;
    await response.body?.cancel();
    throw new ApiError(`${method} ${path} returned ${response.status}`, response.status);
  }

  async function parsed<T>(path: string, response: Response, schema: z.ZodType<T>): Promise<T> {
    const result = schema.safeParse(await response.json().catch(() => undefined));
    if (!result.success) throw new ApiError(`${path} returned data in the wrong shape`);
    return result.data;
  }

  const jobPath = (job: ClaimedJob, action: string) =>
    `/jobs/${encodeURIComponent(job.submissionId)}/${action}`;

  return {
    async claim() {
      const response = await call('POST', '/claim', {});
      if (response.status === 204) return null;
      await expectOk('POST', '/claim', response);
      return parsed('/claim', response, claimedJobSchema);
    },

    async tests(questionId, revision) {
      const path = `/questions/${encodeURIComponent(questionId)}/tests?revision=${revision}`;
      const response = await call('GET', path);
      await expectOk('GET', path, response);
      return parsed(path, response, testsSchema);
    },

    async heartbeat(job, testsPassed) {
      const path = jobPath(job, 'heartbeat');
      const response = await call('POST', path, { leaseToken: job.leaseToken, testsPassed });
      await expectOk('POST', path, response);
      await response.body?.cancel();
    },

    async release(job, reason) {
      const path = jobPath(job, 'release');
      const response = await call('POST', path, {
        leaseToken: job.leaseToken,
        reason: reason.slice(0, 200),
      });
      await expectOk('POST', path, response);
      await response.body?.cancel();
    },

    async result(job, result) {
      const path = jobPath(job, 'result');
      const response = await call('POST', path, { leaseToken: job.leaseToken, ...result });
      await expectOk('POST', path, response);
      await response.body?.cancel();
    },
  };
}
