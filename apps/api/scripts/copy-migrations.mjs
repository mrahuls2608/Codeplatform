// Copies SQL migrations next to the compiled code, so `node dist/db/migrate.js` finds them.
import { cpSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
cpSync(path.join(root, 'src/db/migrations'), path.join(root, 'dist/db/migrations'), {
  recursive: true,
});
