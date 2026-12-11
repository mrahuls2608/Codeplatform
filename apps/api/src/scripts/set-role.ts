import { loadConfig } from '../config.js';
import { roleSchema } from '../contracts/admin.js';
import { createDatabase } from '../db/client.js';
import { AppError } from '../http/errors.js';
import { changeUser, userIdByEmail } from '../modules/admin/index.js';

/**
 * Sets a person's platform role from the server, for the first admin:
 *
 *   node dist/scripts/set-role.js <email> <USER|REVIEWER|ADMIN> "<reason>"
 *
 * The same rules as the admin page apply, and the audit log records it with
 * no actor. Admins sign in with Google or GitHub, so that person connects one
 * first.
 */
const usage = 'Usage: set-role <email> <USER|REVIEWER|ADMIN> "<reason>"';

const [email, roleArg, ...reasonWords] = process.argv.slice(2);
const role = roleSchema.safeParse(roleArg?.toUpperCase());
const reason = reasonWords.join(' ').trim() || 'Set from the server command line';
if (!email || !role.success) {
  console.error(usage);
  process.exit(2);
}

const config = loadConfig();
const handle = createDatabase({ url: config.databaseUrl, max: 1 });
try {
  const id = await userIdByEmail(handle.db, email);
  if (!id) throw new AppError('NOT_FOUND', `No account uses ${email}.`);
  const user = await changeUser(handle.db, null, id, { role: role.data, reason });
  console.log(`${user.username} is now ${user.role}.`);
} catch (error) {
  console.error(error instanceof AppError ? error.message : error);
  process.exitCode = 1;
} finally {
  await handle.close();
}
