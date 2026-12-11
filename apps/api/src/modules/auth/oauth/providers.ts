import * as client from 'openid-client';
import type { Config, OAuthClient } from '../../../config.js';
import type { OAuthProviderName } from '../../../db/schema/index.js';
import { usernamePattern } from '../username.js';

export type ProviderKey = 'google' | 'github';
export const providerKeys = ['google', 'github'] as const satisfies readonly ProviderKey[];

/** What a provider tells us about the person. */
export type ProviderProfile = {
  /** The provider's stable ID: Google `sub`, GitHub user ID. */
  providerId: string;
  /** Lower case, and only if the provider has verified it; else null. */
  verifiedEmail: string | null;
  /** A username to offer on the finish page, if one fits our rules. */
  suggestedUsername: string | null;
};

/** Random values kept in the browser's cookie between the two redirects. */
export type Checks = { state: string; codeVerifier: string; nonce: string };

export type OAuthProvider = {
  key: ProviderKey;
  name: OAuthProviderName;
  label: string;
  authorizationUrl(redirectUri: string, checks: Checks): Promise<URL>;
  /** Swaps the code for the person's profile. Throws if any check fails. */
  finish(callbackUrl: URL, checks: Checks): Promise<ProviderProfile>;
};

export type OAuthProviders = Partial<Record<ProviderKey, OAuthProvider>>;

/** Where each provider lives. Tests point these at a fake server. */
export type ProviderEndpoints = {
  google: { issuer: string; authorization: string; token: string; jwks: string };
  github: { authorization: string; token: string; api: string };
};

export const realEndpoints: ProviderEndpoints = {
  google: {
    issuer: 'https://accounts.google.com',
    authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    jwks: 'https://www.googleapis.com/oauth2/v3/certs',
  },
  github: {
    authorization: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    api: 'https://api.github.com',
  },
};

type Options = {
  endpoints?: ProviderEndpoints;
  /** Tests only: the fake providers listen on plain http. */
  allowHttp?: boolean;
  /** How long to wait for a provider, in milliseconds. */
  timeoutMs?: number;
};

/** The providers whose keys are set (docs/security.md, section 5). */
export function createProviders(oauth: Config['oauth'], options: Options = {}): OAuthProviders {
  const endpoints = options.endpoints ?? realEndpoints;
  const providers: OAuthProviders = {};
  if (oauth.google) providers.google = google(oauth.google, endpoints.google, options);
  if (oauth.github) providers.github = github(oauth.github, endpoints.github, options);
  return providers;
}

function configure(
  server: client.ServerMetadata,
  keys: OAuthClient,
  options: Options,
): client.Configuration {
  const config = new client.Configuration(server, keys.clientId, keys.clientSecret);
  config.timeout = Math.ceil((options.timeoutMs ?? 10_000) / 1000);
  if (options.allowHttp) client.allowInsecureRequests(config);
  return config;
}

async function authorizationUrl(
  config: client.Configuration,
  redirectUri: string,
  checks: Checks,
  extra: Record<string, string>,
): Promise<URL> {
  return client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    code_challenge: await client.calculatePKCECodeChallenge(checks.codeVerifier),
    code_challenge_method: 'S256',
    state: checks.state,
    ...extra,
  });
}

/** Google is OpenID Connect: the ID token carries the ID and email. */
function google(keys: OAuthClient, at: ProviderEndpoints['google'], options: Options) {
  const config = configure(
    {
      issuer: at.issuer,
      authorization_endpoint: at.authorization,
      token_endpoint: at.token,
      jwks_uri: at.jwks,
    },
    keys,
    options,
  );
  return {
    key: 'google',
    name: 'GOOGLE',
    label: 'Google',
    authorizationUrl: (redirectUri, checks) =>
      authorizationUrl(config, redirectUri, checks, {
        scope: 'openid email profile',
        nonce: checks.nonce,
        prompt: 'select_account',
      }),
    async finish(callbackUrl, checks) {
      const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
        pkceCodeVerifier: checks.codeVerifier,
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub) throw new Error('Google sent no ID token subject');
      const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
      return {
        providerId: claims.sub,
        verifiedEmail: email && claims.email_verified === true ? email : null,
        suggestedUsername: suggestUsername(email?.split('@')[0]),
      };
    },
  } satisfies OAuthProvider;
}

type GitHubUser = { id: number; login: string };
type GitHubEmail = { email: string; primary: boolean; verified: boolean };

/** GitHub is plain OAuth 2: the API gives the ID and the verified emails. */
function github(keys: OAuthClient, at: ProviderEndpoints['github'], options: Options) {
  const config = configure(
    {
      issuer: 'https://github.com',
      authorization_endpoint: at.authorization,
      token_endpoint: at.token,
    },
    keys,
    options,
  );
  const api = async <T>(accessToken: string, path: string): Promise<T> => {
    const response = await client.fetchProtectedResource(
      config,
      accessToken,
      new URL(`${at.api}${path}`),
      'GET',
      undefined,
      new Headers({ Accept: 'application/vnd.github+json', 'User-Agent': 'CodePlatform' }),
    );
    if (!response.ok) throw new Error(`GitHub ${path} answered ${response.status}`);
    return (await response.json()) as T;
  };
  return {
    key: 'github',
    name: 'GITHUB',
    label: 'GitHub',
    authorizationUrl: (redirectUri, checks) =>
      authorizationUrl(config, redirectUri, checks, {
        // Read-only: the person's ID, login and email addresses.
        scope: 'read:user user:email',
        allow_signup: 'true',
      }),
    async finish(callbackUrl, checks) {
      const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
        pkceCodeVerifier: checks.codeVerifier,
        expectedState: checks.state,
      });
      const [user, emails] = await Promise.all([
        api<GitHubUser>(tokens.access_token, '/user'),
        api<GitHubEmail[]>(tokens.access_token, '/user/emails'),
      ]);
      if (!Number.isSafeInteger(user.id)) throw new Error('GitHub sent no user ID');
      // The primary address, only if GitHub has verified it.
      const primary = emails.find((e) => e.primary && e.verified);
      return {
        providerId: String(user.id),
        verifiedEmail: primary ? primary.email.toLowerCase() : null,
        suggestedUsername: suggestUsername(user.login),
      };
    },
  } satisfies OAuthProvider;
}

/** A name the finish page can offer, or null if it can't fit our rules. */
export function suggestUsername(source: string | undefined): string | null {
  if (!source) return null;
  const cleaned = source
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_-]+/g, '')
    .replace(/^[^A-Za-z]+/, '')
    .slice(0, 20);
  return usernamePattern.test(cleaned) ? cleaned : null;
}
