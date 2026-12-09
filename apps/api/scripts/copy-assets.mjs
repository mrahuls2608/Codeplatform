// Copies files that aren't code next to the compiled code: SQL migrations, so
// `node dist/db/migrate.js` finds them, and the common-password list.
import { cpSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const copy = (from) =>
  cpSync(path.join(root, 'src', from), path.join(root, 'dist', from), { recursive: true });

copy('db/migrations');
copy('modules/auth/common-passwords.txt');
