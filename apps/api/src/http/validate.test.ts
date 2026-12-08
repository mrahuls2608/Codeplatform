import type { Request } from 'express';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AppError } from './errors.js';
import { validate } from './validate.js';

const fakeRequest = (parts: Partial<Pick<Request, 'body' | 'query' | 'params'>>) =>
  parts as Request;

describe('validate', () => {
  const schemas = {
    params: z.strictObject({ id: z.uuid() }),
    query: z.strictObject({ limit: z.coerce.number().int().max(100).default(20) }),
    body: z.strictObject({ title: z.string().min(1, 'Enter a title.') }),
  };

  test('returns typed, parsed values', () => {
    const id = '0190f7b4-7c1e-7cc0-8000-000000000000';
    const result = validate(
      fakeRequest({ params: { id }, query: { limit: '5' }, body: { title: 'Two sum' } }),
      schemas,
    );
    expect(result).toEqual({ params: { id }, query: { limit: 5 }, body: { title: 'Two sum' } });
  });

  test('reports every bad field together as VALIDATION_FAILED', () => {
    const run = () =>
      validate(fakeRequest({ params: { id: 'nope' }, query: {}, body: { title: '' } }), schemas);
    expect(run).toThrow(AppError);
    try {
      run();
    } catch (error) {
      const appError = error as AppError;
      expect(appError.code).toBe('VALIDATION_FAILED');
      expect(appError.status).toBe(400);
      expect(appError.fields?.id).toBeDefined();
      expect(appError.fields?.title).toBe('Enter a title.');
    }
  });

  test('refuses unknown fields', () => {
    expect(() =>
      validate(fakeRequest({ body: { title: 'ok', isAdmin: true } }), { body: schemas.body }),
    ).toThrow(AppError);
  });
});
