import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll } from 'vitest';
import type { ProviderEndpoints } from '../../src/modules/auth/oauth/providers.js';

/**
 * A stand-in for Google and GitHub that follows their rules: codes work once,
 * PKCE must match, client secrets are checked, and Google signs its ID token.
 * Tests "approve" an authorization URL instead of clicking through a page.
 */
export const fakeClients = {
  google: { clientId: 'google-test-client', clientSecret: 'google-test-secret' },
  github: { clientId: 'github-test-client', clientSecret: 'github-test-secret' },
} as const;

export type GoogleProfile = { sub: string; email?: string; emailVerified?: boolean };
export type GitHubProfile = {
  id: number;
  login: string;
  emails: { email: string; primary: boolean; verified: boolean }[];
};

type Grant =
  | {
      provider: 'google';
      profile: GoogleProfile;
      nonce: string;
      challenge: string;
      redirect: string;
    }
  | { provider: 'github'; profile: GitHubProfile; challenge: string; redirect: string };

export type Tamper = {
  /** Google: put this nonce in the ID token instead of the one asked for. */
  nonce?: string;
  /** The token endpoint fails, as in an outage. */
  outage?: boolean;
};

export function useFakeOAuth() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'test-key';
  const grants = new Map<string, Grant & { tamper: Tamper }>();
  const githubTokens = new Map<string, GitHubProfile>();
  let server: Server;
  let base = '';

  beforeAll(async () => {
    server = createServer((req, res) => void route(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  async function route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', base);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/google/jwks') {
      return json(200, {
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }],
      });
    }

    if (url.pathname === '/google/token' || url.pathname === '/github/token') {
      const provider = url.pathname === '/google/token' ? 'google' : 'github';
      let raw = '';
      for await (const chunk of req) raw += String(chunk);
      const form = new URLSearchParams(raw);
      // client_secret_basic or client_secret_post: both providers accept either.
      const [id, secret] = req.headers.authorization
        ? basicAuth(req.headers.authorization)
        : [form.get('client_id') ?? '', form.get('client_secret') ?? ''];
      const keys = fakeClients[provider];
      if (id !== keys.clientId || secret !== keys.clientSecret) {
        return json(401, { error: 'invalid_client' });
      }
      const code = form.get('code') ?? '';
      const grant = grants.get(code);
      grants.delete(code); // codes work once
      if (!grant) return json(400, { error: 'invalid_grant' });
      if (grant.tamper.outage) return json(503, { error: 'temporarily_unavailable' });
      if (
        grant.provider !== provider ||
        form.get('grant_type') !== 'authorization_code' ||
        form.get('redirect_uri') !== grant.redirect ||
        s256(form.get('code_verifier') ?? '') !== grant.challenge
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      const accessToken = randomBytes(16).toString('hex');
      if (grant.provider === 'github') {
        githubTokens.set(accessToken, grant.profile);
        return json(200, {
          access_token: accessToken,
          token_type: 'bearer',
          scope: 'read:user,user:email',
        });
      }
      const now = Math.floor(Date.now() / 1000);
      const idToken = jwt({
        iss: `${base}/google`,
        aud: fakeClients.google.clientId,
        sub: grant.profile.sub,
        ...(grant.profile.email && {
          email: grant.profile.email,
          email_verified: grant.profile.emailVerified ?? true,
        }),
        nonce: grant.tamper.nonce ?? grant.nonce,
        iat: now,
        exp: now + 3600,
      });
      return json(200, {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: idToken,
      });
    }

    if (url.pathname === '/github/api/user' || url.pathname === '/github/api/user/emails') {
      const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
      const profile = githubTokens.get(token);
      if (!profile) return json(401, { message: 'Bad credentials' });
      return url.pathname.endsWith('/emails')
        ? json(200, profile.emails)
        : json(200, { id: profile.id, login: profile.login });
    }

    json(404, { error: 'not_found' });
  }

  function jwt(payload: object): string {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${part({ alg: 'RS256', typ: 'JWT', kid })}.${part(payload)}`;
    return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`;
  }

  /**
   * Plays the person pressing "Allow" on the provider's page. Returns the
   * callback path and query the provider would redirect the browser to.
   */
  function approve(
    authorizationUrl: string,
    profile: GoogleProfile | GitHubProfile,
    tamper: Tamper = {},
  ): string {
    const url = new URL(authorizationUrl);
    const provider = url.pathname.startsWith('/google') ? 'google' : 'github';
    const p = url.searchParams;
    if (p.get('client_id') !== fakeClients[provider].clientId) throw new Error('wrong client_id');
    if (p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256') {
      throw new Error('not a PKCE code request');
    }
    const code = randomBytes(16).toString('hex');
    const common = {
      challenge: p.get('code_challenge') ?? '',
      redirect: p.get('redirect_uri') ?? '',
      tamper,
    };
    grants.set(
      code,
      provider === 'google'
        ? { provider, profile: profile as GoogleProfile, nonce: p.get('nonce') ?? '', ...common }
        : { provider, profile: profile as GitHubProfile, ...common },
    );
    const back = new URL(common.redirect);
    back.search = new URLSearchParams({ code, state: p.get('state') ?? '' }).toString();
    return `${back.pathname}${back.search}`;
  }

  /** Where the fake lives, for createProviders. Read after the server starts. */
  const endpoints = (): ProviderEndpoints => ({
    google: {
      issuer: `${base}/google`,
      authorization: `${base}/google/authorize`,
      token: `${base}/google/token`,
      jwks: `${base}/google/jwks`,
    },
    github: {
      authorization: `${base}/github/authorize`,
      token: `${base}/github/token`,
      api: `${base}/github/api`,
    },
  });

  return { approve, endpoints };
}

function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function basicAuth(header: string | undefined): [string, string] {
  const encoded = /^Basic (.+)$/i.exec(header ?? '')?.[1];
  if (!encoded) return ['', ''];
  const [id = '', secret = ''] = Buffer.from(encoded, 'base64').toString().split(':');
  // RFC 6749 section 2.3.1: both parts are form-encoded.
  return [
    decodeURIComponent(id.replace(/\+/g, ' ')),
    decodeURIComponent(secret.replace(/\+/g, ' ')),
  ];
}
