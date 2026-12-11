import { cookies } from 'next/headers';
import { cache } from 'react';
import { loadServerEnv } from '@/env';
import { ApiError, createApiClient, type ApiResponse } from '@/lib/api-client';

export type Provider = ApiResponse<'get', '/api/v1/auth/oauth/providers'>['providers'][number];
export type PendingSignup = ApiResponse<'get', '/api/v1/auth/oauth/signup'>;

const signupCookieName = '__Host-oauth-signup';
const serverApi = () => createApiClient({ baseUrl: loadServerEnv().API_INTERNAL_URL });

/**
 * The Google and GitHub buttons to show: only providers whose keys are set
 * on the API. If the API can't say, no buttons; email sign-in still works.
 */
export const getProviders = cache(async (): Promise<Provider[]> => {
  try {
    return (await serverApi().get('/api/v1/auth/oauth/providers', { cache: 'no-store' })).providers;
  } catch {
    return [];
  }
});

/** The first Google or GitHub sign-in waiting for a username, or null. */
export async function getPendingSignup(): Promise<PendingSignup | null> {
  const token = (await cookies()).get(signupCookieName)?.value;
  if (!token) return null;
  try {
    return await serverApi().get('/api/v1/auth/oauth/signup', {
      headers: { Cookie: `${signupCookieName}=${token}` },
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'BAD_TOKEN') return null;
    throw error;
  }
}

export const providerLabels: Record<string, string> = { google: 'Google', github: 'GitHub' };

/**
 * Why the API sent the person back to /signin?error=… after Google or
 * GitHub, in words (the reasons are listed in apps/api/openapi.json).
 */
export function oauthProblem(
  error: unknown,
  providerKey: unknown,
): { title: string; text: string } | null {
  if (typeof error !== 'string') return null;
  const name =
    (typeof providerKey === 'string' && providerLabels[providerKey]) || 'Google or GitHub';
  const problems: Record<string, { title: string; text: string }> = {
    cancelled: {
      title: `Sign-in with ${name} was cancelled`,
      text: 'Nothing was changed. Try again, or use your email and password.',
    },
    expired: {
      title: 'That sign-in took too long',
      text: `Start again with the ${name} button below.`,
    },
    failed: {
      title: `Sign-in with ${name} didn't work`,
      text: 'Try again in a minute, or use your email and password.',
    },
    'no-email': {
      title: `${name} didn't share a verified email`,
      text: `Verify your email with ${name} and make it your primary address there, then try again. Or create an account with email and password.`,
    },
    'email-in-use': {
      title: 'An account already uses this email',
      text: `Sign in with your password and verify your email. After that, ${name} signs in to the same account.`,
    },
    'other-account': {
      title: `Your account uses a different ${name} account`,
      text: `Sign in with the ${name} account you connected before, or with your password.`,
    },
    banned: {
      title: 'This account is banned',
      text: 'Contact support if you think this is a mistake.',
    },
    unavailable: { title: 'This account was deleted', text: 'Create a new account to continue.' },
    'too-many': { title: 'Too many attempts', text: 'Wait a few minutes, then try again.' },
    off: {
      title: `Sign-in with ${name} isn't available`,
      text: 'Use your email and password instead.',
    },
  };
  return problems[error] ?? null;
}
