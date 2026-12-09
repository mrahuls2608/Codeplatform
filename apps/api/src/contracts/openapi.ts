import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { loginBodySchema, meSchema, registerBodySchema, userSchema } from './auth.js';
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

  const session = registry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: '__Host-session',
    description: 'Set by register and login. HttpOnly, Secure, SameSite=Lax, 14 days.',
  });
  const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } });
  const error = (description: string) => ({ description, content: json(errorBodySchema) });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/register',
    tags: ['Sign-in'],
    summary: 'Register with a username, email and password, and sign in',
    request: { body: { content: json(registerBodySchema) } },
    responses: {
      201: {
        description: 'Registered and signed in; sets the session cookie',
        content: json(userSchema),
      },
      400: error('VALIDATION_FAILED, with a message per field'),
      409: error('EMAIL_TAKEN or USERNAME_TAKEN'),
      429: error('TOO_MANY_REQUESTS: 5 per hour per IP'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/login',
    tags: ['Sign-in'],
    summary: 'Sign in with email and password',
    request: { body: { content: json(loginBodySchema) } },
    responses: {
      200: { description: 'Signed in; sets the session cookie', content: json(userSchema) },
      400: error('VALIDATION_FAILED'),
      401: error('WRONG_CREDENTIALS: the same for an unknown email and a wrong password'),
      403: error('NOT_ALLOWED: banned, or an admin (admins use Google or GitHub)'),
      429: error('TOO_MANY_REQUESTS: 10 per minute per IP, 5 failures per 15 minutes'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/logout',
    tags: ['Sign-in'],
    summary: 'Sign out: ends the session on the server',
    security: [{ [session.name]: [] }],
    responses: {
      204: { description: 'Signed out; clears the session cookie' },
      401: error('NOT_SIGNED_IN'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/me',
    tags: ['Sign-in'],
    summary: 'The signed-in person, their emails and accounts',
    security: [{ [session.name]: [] }],
    responses: {
      200: { description: 'Signed in', content: json(meSchema) },
      401: error('NOT_SIGNED_IN'),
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
