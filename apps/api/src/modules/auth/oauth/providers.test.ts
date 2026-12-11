import { describe, expect, test } from 'vitest';
import { suggestUsername } from './providers.js';
import { safeReturnTo } from './return-to.js';

describe('suggestUsername', () => {
  test('keeps a name that already fits', () => {
    expect(suggestUsername('octo-cat_9')).toBe('octo-cat_9');
  });

  test('drops characters usernames cannot have, and leading digits', () => {
    expect(suggestUsername('ravi.kumar+jobs')).toBe('ravikumarjobs');
    expect(suggestUsername('42coder')).toBe('coder');
    expect(suggestUsername('José')).toBe('Jose');
  });

  test('shortens to 20 characters', () => {
    expect(suggestUsername('a'.repeat(30))).toBe('a'.repeat(20));
  });

  test('gives up when nothing usable is left', () => {
    expect(suggestUsername('12')).toBeNull();
    expect(suggestUsername('李明')).toBeNull();
    expect(suggestUsername(undefined)).toBeNull();
  });
});

describe('safeReturnTo', () => {
  test('keeps a path on this site, with its query and hash', () => {
    expect(safeReturnTo('/questions/two-sum?tab=solve#editor')).toBe(
      '/questions/two-sum?tab=solve#editor',
    );
  });

  test('sends anything off-site home', () => {
    for (const value of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      'javascript:alert(1)',
      '',
      undefined,
      ['/a'],
    ]) {
      expect(safeReturnTo(value)).toBe('/');
    }
  });

  test('never returns to a sign-in page', () => {
    for (const page of [
      '/signin',
      '/signup',
      '/signup/finish',
      '/forgot-password',
      '/reset-password',
    ]) {
      expect(safeReturnTo(page)).toBe('/');
    }
  });
});
