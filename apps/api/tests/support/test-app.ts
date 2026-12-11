import { afterAll, inject } from 'vitest';
import { createApp } from '../../src/app.js';
import { errorBodySchema, type ErrorCode } from '../../src/contracts/errors.js';
import { createDatabase, type DatabaseHandle } from '../../src/db/client.js';
import { createMemoryMailer } from '../../src/email/mailer.js';
import { createLogger } from '../../src/logger.js';
import type { OAuthProviders } from '../../src/modules/auth/index.js';

export const testOrigin = 'http://localhost:3000';
export const silentLogger = createLogger({ logLevel: 'silent', env: 'test' });

/** A database handle on the test container, closed after the file's tests. */
export function useTestDatabase(): DatabaseHandle {
  const database = createDatabase({ url: inject('databaseUrl'), max: 4 });
  afterAll(() => database.close());
  return database;
}

/** The real app wired to the test database. */
export function useTestApp(options: { oauthProviders?: OAuthProviders } = {}) {
  const database = useTestDatabase();
  const mailer = createMemoryMailer();
  const app = createApp({
    config: { appOrigin: testOrigin, trustProxy: 'loopback' },
    database,
    logger: silentLogger,
    mailer,
    oauthProviders: options.oauthProviders ?? {},
  });
  return { app, database, mailer };
}

/** The error code of a failed response, checked against the Error schema. */
export function errorCode(res: { body: unknown }): ErrorCode {
  return errorBodySchema.parse(res.body).error.code;
}
