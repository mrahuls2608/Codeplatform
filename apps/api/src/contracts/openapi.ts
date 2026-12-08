import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { errorBodySchema } from './errors.js';
import { healthSchema, readinessSchema } from './health.js';

/**
 * Every endpoint is registered here with its Zod schemas. `pnpm openapi`
 * writes the result to openapi.json, which the web app generates types from.
 */
export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  // Listed even before an endpoint returns it, so clients can import the type.
  // The schema has `id: 'Error'`, so Zod files it under $defs.
  const errorJsonSchema = z.toJSONSchema(errorBodySchema).$defs?.Error;
  if (!errorJsonSchema) throw new Error('Error schema did not convert');
  type SchemaObject = Parameters<typeof registry.registerComponent<'schemas'>>[2];
  registry.registerComponent('schemas', 'Error', errorJsonSchema as SchemaObject);

  registry.registerPath({
    method: 'get',
    path: '/healthz',
    tags: ['Health'],
    summary: 'The process is running',
    responses: {
      200: { description: 'Running', content: { 'application/json': { schema: healthSchema } } },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/readyz',
    tags: ['Health'],
    summary: 'The process can reach the database',
    responses: {
      200: { description: 'Ready', content: { 'application/json': { schema: readinessSchema } } },
      503: {
        description: 'Not ready',
        content: { 'application/json': { schema: readinessSchema } },
      },
    },
  });

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'CodePlatform API',
      version: '0.1.0',
      description:
        'Business endpoints live under /api/v1. Errors always use the Error schema; see docs/api-spec.md.',
    },
    servers: [{ url: '/' }],
  });
}
