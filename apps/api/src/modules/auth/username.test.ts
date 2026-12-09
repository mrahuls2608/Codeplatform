import { describe, expect, test } from 'vitest';
import { usernameProblem } from './username.js';

describe('username rules', () => {
  test.each(['ravi', 'Ravi_K', 'a-b', 'x2345678901234567890'])('accepts %s', (name) => {
    expect(usernameProblem(name)).toBeNull();
  });

  test.each([
    ['ab', 'too short'],
    ['x23456789012345678901', 'too long'],
    ['2ravi', 'starts with a digit'],
    ['_ravi', 'starts with an underscore'],
    ['ra vi', 'has a space'],
    ['ravi.k', 'has a dot'],
    ['rávi', 'has a non-ASCII letter'],
  ])('refuses %s (%s)', (name) => {
    expect(usernameProblem(name)).toMatch(/3 to 20/);
  });

  test.each(['admin', 'Admin', 'SUPPORT', 'help'])('refuses the reserved name %s', (name) => {
    expect(usernameProblem(name)).toMatch(/reserved/);
  });

  test('refuses the deleted- prefix kept for removed accounts', () => {
    expect(usernameProblem('deleted-ravi')).not.toBeNull();
    expect(usernameProblem('Deleted-ravi')).not.toBeNull();
  });
});
