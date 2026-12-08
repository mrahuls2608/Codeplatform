import type { Request } from 'express';
import type { z } from 'zod';
import { AppError } from './errors.js';

type Schemas = {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
};

type Parsed<S extends Schemas> = {
  [K in keyof S]: S[K] extends z.ZodType ? z.output<S[K]> : never;
};

/**
 * Checks body, query and params against Zod schemas and returns typed values.
 * Use `z.strictObject` in schemas so unknown fields are refused. All problems
 * are reported together as VALIDATION_FAILED with one message per field.
 */
export function validate<S extends Schemas>(req: Request, schemas: S): Parsed<S> {
  const fields: Record<string, string> = {};
  const result: Record<string, unknown> = {};

  for (const part of ['params', 'query', 'body'] as const) {
    const schema = schemas[part];
    if (!schema) continue;
    const parsed = schema.safeParse(req[part] ?? {});
    if (parsed.success) {
      result[part] = parsed.data;
      continue;
    }
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join('.') : part;
      fields[key] ??= issue.message;
    }
  }

  if (Object.keys(fields).length > 0) {
    throw new AppError('VALIDATION_FAILED', undefined, { fields });
  }
  return result as Parsed<S>;
}
