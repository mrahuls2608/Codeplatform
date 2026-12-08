import { loadConfig } from '../config.js';
import { createDatabase } from './client.js';

/**
 * Local sample data: users, questions and events as they are added in later
 * phases. Refuses to run in production.
 */
async function seed(): Promise<void> {
  const config = loadConfig();
  if (config.env === 'production') {
    throw new Error('Refusing to seed a production database.');
  }
  const handle = createDatabase({ url: config.databaseUrl, max: 1 });
  try {
    // Phase 0 has no sample data yet. Accounts and questions add theirs here.
    await handle.pool.query('SELECT 1');
    console.log('Seed finished: nothing to add yet.');
  } finally {
    await handle.close();
  }
}

await seed();
