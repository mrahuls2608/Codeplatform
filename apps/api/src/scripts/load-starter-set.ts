import { sql } from 'drizzle-orm';
import { loadConfig } from '../config.js';
import { createDatabase } from '../db/client.js';
import { users } from '../db/schema/index.js';
import { loadStarterSet } from '../seed/index.js';

/**
 * Publishes the starter questions (30 coding questions and the MCQs) from the server:
 *
 *   node dist/scripts/load-starter-set.js <admin username>
 *
 * Questions whose slug already exists are skipped, so it is safe to run again.
 */
const [username] = process.argv.slice(2);
if (!username) {
  console.error('Usage: load-starter-set <admin username>');
  process.exit(2);
}

const config = loadConfig();
const handle = createDatabase({ url: config.databaseUrl, max: 2 });
try {
  const [admin] = await handle.db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(sql`lower(${users.username}) = lower(${username})`);
  if (admin?.role !== 'ADMIN') throw new Error(`${username} is not an admin.`);
  const { added, skipped } = await loadStarterSet(handle.db, admin.id);
  console.log(`Added ${added.length} questions, skipped ${skipped.length} that already exist.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await handle.close();
}
