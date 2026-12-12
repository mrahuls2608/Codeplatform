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

  test('treats an empty support email as not set, and checks a real one', () => {
    expect(loadServerEnv({ SUPPORT_EMAIL: '' }).SUPPORT_EMAIL).toBeUndefined();
    expect(loadServerEnv({ SUPPORT_EMAIL: 'help@example.com' }).SUPPORT_EMAIL).toBe(
      'help@example.com',
    );
    expect(() => loadServerEnv({ SUPPORT_EMAIL: 'nope' })).toThrow(/SUPPORT_EMAIL/);
  });
});
