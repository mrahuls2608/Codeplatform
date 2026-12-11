import { cookies } from 'next/headers';
import { loadServerEnv } from '@/env';
import { createApiClient } from '@/lib/api-client';
import { sessionCookieName } from './current-user';

/**
 * An API client for server components that acts as the signed-in person:
 * it forwards their session cookie and never caches. Server components only.
 */
export async function serverApi() {
  const token = (await cookies()).get(sessionCookieName)?.value;
  return createApiClient({
    baseUrl: loadServerEnv().API_INTERNAL_URL,
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        cache: 'no-store',
        headers: {
          ...(init?.headers as Record<string, string> | undefined),
          ...(token && { Cookie: `${sessionCookieName}=${token}` }),
        },
      }),
  });
}
