import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildOpenApiDocument } from '../contracts/openapi.js';

const target = path.join(import.meta.dirname, '../../openapi.json');
await writeFile(target, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
console.log('Wrote openapi.json');
