import { describe, expect, test } from 'vitest';
import { authHref, safeReturnTo } from './return-to';

describe('safeReturnTo', () => {
  test.each([
    ['/questions/two-sum', '/questions/two-sum'],
    ['/questions?difficulty=easy#list', '/questions?difficulty=easy#list'],
    ['/', '/'],
  ])('keeps the site path %s', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });

  test.each([
    ['another site', 'https://evil.example/'],
    ['a protocol-relative link', '//evil.example/path'],
    ['a backslash trick', '/\\evil.example'],
    ['a tab hiding //', '/\t/evil.example'],
    ['a newline', '/ok\nSet-Cookie: x'],
    ['javascript:', 'javascript:alert(1)'],
    ['a relative path', 'questions'],
    ['an empty value', ''],
    ['a list of values', ['/a', '/b']],
    ['nothing', undefined],
    ['a very long path', `/${'a'.repeat(2001)}`],
  ])('sends %s home', (_name, input) => {
    expect(safeReturnTo(input)).toBe('/');
  });

  test('never returns to the sign-in or sign-up page', () => {
    expect(safeReturnTo('/signin')).toBe('/');
    expect(safeReturnTo('/signup?returnTo=/x')).toBe('/');
    expect(safeReturnTo('/forgot-password')).toBe('/');
    expect(safeReturnTo('/reset-password?token=abc')).toBe('/');
  });

  test('normalises dot segments without leaving the site', () => {
    expect(safeReturnTo('/a/../../b')).toBe('/b');
  });
});

describe('authHref', () => {
  test('adds returnTo for a real page', () => {
    expect(authHref('/signin', '/questions/two-sum')).toBe(
      '/signin?returnTo=%2Fquestions%2Ftwo-sum',
    );
  });

  test('leaves it out for the home page and auth pages', () => {
    expect(authHref('/signin', '/')).toBe('/signin');
    expect(authHref('/signup', '/signin')).toBe('/signup');
    expect(authHref('/signup', null)).toBe('/signup');
  });
});
