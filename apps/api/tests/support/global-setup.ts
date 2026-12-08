import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { createDatabase } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';

declare module 'vitest' {
  // Declaration merging needs an interface.
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * Starts one real PostgreSQL for the API tests and runs every migration.
 * The database is never mocked (docs/testing.md).
 */
export default async function setup(project: TestProject) {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase('codeplatform_test')
    .start();
  const databaseUrl = container.getConnectionUri();

  const handle = createDatabase({ url: databaseUrl, max: 1 });
  await runMigrations(handle.db);
  await handle.close();

  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await container.stop();
  };
}
