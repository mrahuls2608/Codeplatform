import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, inject } from 'vitest';
import { createApp } from '../../src/app.js';
import { errorBodySchema, type ErrorCode } from '../../src/contracts/errors.js';
import { createDatabase, type DatabaseHandle } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createMemoryMailer } from '../../src/email/mailer.js';
import { createLogger } from '../../src/logger.js';
import type { OAuthProviders } from '../../src/modules/auth/index.js';
import type { PaymentGateway } from '../../src/modules/billing/index.js';

export const testOrigin = 'http://localhost:3000';
export const silentLogger = createLogger({ logLevel: 'silent', env: 'test' });

/** A database handle on the test container, closed after the file's tests. */
export function useTestDatabase(): DatabaseHandle {
  const database = createDatabase({ url: inject('databaseUrl'), max: 4 });
  afterAll(() => database.close());
  return database;
}

/**
 * A fresh, migrated database for one test file, for tests that change
 * something every file shares, such as who the admins are. Dropped afterwards.
 */
export function useOwnTestDatabase(): DatabaseHandle {
  const sharedUrl = inject('databaseUrl');
  const name = `own_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(sharedUrl);
  url.pathname = `/${name}`;
  // pg connects lazily, so the pool can exist before the database does.
  const database = createDatabase({ url: url.toString(), max: 4 });
  const admin = createDatabase({ url: sharedUrl, max: 1 });

  beforeAll(async () => {
    await admin.pool.query(`CREATE DATABASE ${name}`);
    await runMigrations(database.db);
  });
  afterAll(async () => {
    await database.close();
    await admin.pool.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.close();
  });
  return database;
}

/** The real app wired to the test database. */
export function useTestApp(
  options: {
    oauthProviders?: OAuthProviders;
    ownDatabase?: boolean;
    payments?: PaymentGateway;
  } = {},
) {
  const database = options.ownDatabase ? useOwnTestDatabase() : useTestDatabase();
  const mailer = createMemoryMailer();
  const app = createApp({
    config: { appOrigin: testOrigin, trustProxy: 'loopback' },
    database,
    logger: silentLogger,
    mailer,
    oauthProviders: options.oauthProviders ?? {},
    payments: options.payments,
  });
  return { app, database, mailer };
}

/** The error code of a failed response, checked against the Error schema. */
export function errorCode(res: { body: unknown }): ErrorCode {
  return errorBodySchema.parse(res.body).error.code;
}
