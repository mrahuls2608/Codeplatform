import { cookies } from 'next/headers';
import { cache } from 'react';
import { loadServerEnv } from '@/env';
import { ApiError, createApiClient, type ApiResponse } from '@/lib/api-client';

export type Me = ApiResponse<'get', '/api/v1/auth/me'>;

export const sessionCookieName = '__Host-session';

/**
 * The signed-in person for this page request, or null. Asks the API with the
 * browser's session cookie, once per request (React `cache`), so the top bar
 * is right on the first paint. Server components only.
 *
 * If the API is unreachable the page still renders, signed out.
 */
export const getCurrentUser = cache(async (): Promise<Me | null> => {
  const token = (await cookies()).get(sessionCookieName)?.value;
  if (!token) return null;

  const api = createApiClient({ baseUrl: loadServerEnv().API_INTERNAL_URL });
  try {
    return await api.get('/api/v1/auth/me', {
      headers: { Cookie: `${sessionCookieName}=${token}` },
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof ApiError && error.code !== 'NOT_SIGNED_IN') {
      // A server log line, so a broken API link shows up in the web server's logs.
      // eslint-disable-next-line no-console -- the web app has no logger yet
      console.error(`Could not load the signed-in user: ${error.code} ${error.message}`);
    }
    return null;
  }
});
