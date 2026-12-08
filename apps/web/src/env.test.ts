import { describe, expect, test } from 'vitest';
import { loadServerEnv } from './env';

describe('loadServerEnv', () => {
  test('has safe defaults for local development', () => {
    expect(loadServerEnv({})).toEqual({
      API_INTERNAL_URL: 'http://localhost:4000',
      SHOW_DESIGN_PAGES: false,
    });
  });

  test('reads the design page switch', () => {
    expect(loadServerEnv({ SHOW_DESIGN_PAGES: 'true' }).SHOW_DESIGN_PAGES).toBe(true);
  });

  test('names a wrong setting', () => {
    expect(() => loadServerEnv({ API_INTERNAL_URL: 'not a url' })).toThrow(/API_INTERNAL_URL/);
  });
});
