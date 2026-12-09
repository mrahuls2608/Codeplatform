import { readFileSync } from 'node:fs';
import { hash, verify, type Algorithm } from '@node-rs/argon2';

// The package exports Algorithm as a const enum, which verbatimModuleSyntax
// can't import as a value. 2 is Algorithm.Argon2id.
const argon2id = 2 satisfies Algorithm;

/** Argon2id with the settings in docs/security.md, section 5. */
const argon2Options = {
  algorithm: argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

export const passwordLength = { min: 10, max: 128 } as const;

const commonPasswords: ReadonlySet<string> = new Set(
  readFileSync(new URL('common-passwords.txt', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#')),
);

/** Why a password can't be used, in words for the person, or null if it's fine. */
export function passwordProblem(password: string): string | null {
  const length = [...password].length;
  if (length < passwordLength.min) return `Use at least ${passwordLength.min} characters.`;
  if (length > passwordLength.max) return `Use at most ${passwordLength.max} characters.`;
  if (commonPasswords.has(password.toLowerCase())) {
    return 'This password is too common. Choose another.';
  }
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, argon2Options);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Checked against when the email is unknown, so both cases take the same time.
const unknownUserHash = hash('not a real password', argon2Options);

/** Spends the same time as a real check, then fails. */
export async function verifyNothing(password: string): Promise<false> {
  await verifyPassword(await unknownUserHash, password);
  return false;
}
