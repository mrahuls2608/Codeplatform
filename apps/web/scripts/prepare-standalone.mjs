// Copies static assets next to the standalone server, the same layout the
// Docker image uses, so `pnpm start` serves exactly what ships.
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const standalone = path.join(root, '.next/standalone');

cpSync(path.join(root, '.next/static'), path.join(standalone, '.next/static'), { recursive: true });
if (existsSync(path.join(root, 'public'))) {
  cpSync(path.join(root, 'public'), path.join(standalone, 'public'), { recursive: true });
}
