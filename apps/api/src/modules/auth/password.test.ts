import { describe, expect, test } from 'vitest';
import { hashPassword, passwordProblem, verifyNothing, verifyPassword } from './password.js';

describe('password rules', () => {
  test('accepts a long, uncommon password', () => {
    expect(passwordProblem('violet-tram-harbour-42')).toBeNull();
  });

  test('refuses passwords shorter than 10 characters', () => {
    expect(passwordProblem('short-pw1')).toMatch(/10/);
  });

  test('refuses passwords longer than 128 characters', () => {
    expect(passwordProblem('a'.repeat(129))).toMatch(/128/);
  });

  test('counts characters, not bytes', () => {
    // 10 emoji are 40 bytes in UTF-8 but 10 characters.
    expect(passwordProblem('🍋'.repeat(10))).toBeNull();
    expect(passwordProblem('🍋'.repeat(9))).not.toBeNull();
  });

  test('refuses common passwords in any letter case', () => {
    expect(passwordProblem('password123')).toMatch(/common/i);
    expect(passwordProblem('PASSWORD123')).toMatch(/common/i);
    expect(passwordProblem('qwertyuiop')).toMatch(/common/i);
  });
});

describe('password hashing', () => {
  test('hashes with Argon2id at the documented cost and verifies', async () => {
    const hash = await hashPassword('violet-tram-harbour-42');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(hash, 'violet-tram-harbour-42')).toBe(true);
    expect(await verifyPassword(hash, 'violet-tram-harbour-43')).toBe(false);
  });

  test('two hashes of one password differ (random salt)', async () => {
    const [a, b] = await Promise.all([
      hashPassword('same-password-1'),
      hashPassword('same-password-1'),
    ]);
    expect(a).not.toBe(b);
  });

  test('a broken hash verifies as false instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'anything-at-all')).toBe(false);
  });

  test('verifyNothing does the work and always says no', async () => {
    await expect(verifyNothing('anything-at-all')).resolves.toBe(false);
  });
});
