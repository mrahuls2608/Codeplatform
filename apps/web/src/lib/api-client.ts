import type { components, paths } from './api-types';

/**
 * Typed client for the API. Paths, responses and error codes come from
 * api-types.ts, which is generated from apps/api/openapi.json
 * (`pnpm api-types`). The web app never imports API code (D-19).
 */

type ErrorBody = components['schemas']['Error'];
export type ApiErrorCode = ErrorBody['error']['code'] | 'NETWORK_ERROR' | 'BAD_RESPONSE';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type PathsWith<M extends Method> = {
  [P in keyof paths]: paths[P] extends Record<M, object> ? P : never;
}[keyof paths];

type JsonContent<R> = R extends { content: { 'application/json': infer T } } ? T : undefined;
type SuccessStatus = 200 | 201 | 202 | 204;
type SuccessBody<Op> = Op extends { responses: infer R }
  ? JsonContent<R[Extract<keyof R, SuccessStatus>]>
  : never;
type RequestBody<Op> = Op extends { requestBody?: infer B } ? JsonContent<NonNullable<B>> : never;

type PostArgs<Op> = [RequestBody<Op>] extends [never]
  ? [body?: undefined, init?: RequestInit]
  : [body: RequestBody<Op>, init?: RequestInit];

export type ApiResponse<M extends Method, P extends PathsWith<M>> = SuccessBody<paths[P][M]>;

export class ApiError extends Error {
  override name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly requestId?: string,
    /** From `Retry-After` on 429 replies: how long to wait before trying again. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const { error } = value;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

export type ApiClientOptions = {
  /** '' in the browser (same origin); API_INTERNAL_URL on the server. */
  baseUrl?: string;
  fetch?: typeof fetch;
};

export function createApiClient({ baseUrl = '', fetch: fetchImpl = fetch }: ApiClientOptions = {}) {
  async function request<T>(method: Method, path: string, body?: unknown, init?: RequestInit) {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        method: method.toUpperCase(),
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...init?.headers,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        "We couldn't reach the server. Check your connection.",
      );
    }

    if (response.status === 204) return undefined as T;

    let data: unknown;
    try {
      const text = await response.text();
      // 202 Accepted and similar replies can come with no body at all.
      if (text === '' && response.ok) return undefined as T;
      data = JSON.parse(text);
    } catch {
      throw new ApiError(response.status, 'BAD_RESPONSE', 'The server sent an unexpected reply.');
    }

    if (response.ok) return data as T;
    if (isErrorBody(data)) {
      const { code, message, fields, requestId } = data.error;
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new ApiError(
        response.status,
        code,
        message,
        fields ?? {},
        requestId,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      );
    }
    throw new ApiError(response.status, 'BAD_RESPONSE', 'The server sent an unexpected reply.');
  }

  return {
    get<P extends PathsWith<'get'>>(path: P, init?: RequestInit) {
      return request<ApiResponse<'get', P>>('get', path, undefined, init);
    },
    /** Endpoints without a request body, such as sign-out, take no body argument. */
    post<P extends PathsWith<'post'>>(path: P, ...args: PostArgs<paths[P]['post']>) {
      const [body, init] = args;
      return request<ApiResponse<'post', P>>('post', path, body, init);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
