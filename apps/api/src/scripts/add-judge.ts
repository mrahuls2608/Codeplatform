import { loadConfig } from '../config.js';
import { createDatabase } from '../db/client.js';
import { addJudge } from '../modules/submissions/index.js';

/**
 * Adds a judge worker, or gives it a new token:
 *
 *   node dist/scripts/add-judge.js <judge-id> [slots]
 *
 * Prints the token once. Put it in the judge's JUDGE_TOKEN; only its SHA-256 is stored.
 */
const [id, slotsArg = '1'] = process.argv.slice(2);
const slots = Number(slotsArg);
if (
  !id ||
  !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) ||
  !Number.isInteger(slots) ||
  slots < 1 ||
  slots > 16
) {
  console.error('Usage: add-judge <judge-id: lowercase letters, digits, hyphens> [slots 1-16]');
  process.exit(2);
}

const config = loadConfig();
const handle = createDatabase({ url: config.databaseUrl, max: 1 });
try {
  const token = await addJudge(handle.db, id, slots);
  console.log(
    `Judge ${id} is ready with ${slots} slot(s). Its JUDGE_TOKEN, shown only now:\n\n${token}\n`,
  );
} finally {
  await handle.close();
}
