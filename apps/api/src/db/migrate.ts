import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig } from '../config.js';
import { createDatabase, type Database } from './client.js';

export const migrationsFolder = path.join(import.meta.dirname, 'migrations');

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder });
}

// Run directly: `pnpm db:migrate`, or `node dist/db/migrate.js` in a deploy.
if (import.meta.main) {
  const config = loadConfig();
  const handle = createDatabase({ url: config.databaseUrl, max: 1 });
  try {
    await runMigrations(handle.db);
    console.log('Migrations are up to date.');
  } finally {
    await handle.close();
  }
}
