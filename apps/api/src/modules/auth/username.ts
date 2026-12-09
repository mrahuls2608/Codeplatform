/**
 * Usernames appear in URLs (/users/ravi) and on leaderboards: 3 to 20 letters,
 * digits, hyphens or underscores, starting with a letter. Compared without
 * letter case, so "Ravi" and "ravi" can't both exist.
 */
export const usernamePattern = /^[A-Za-z][A-Za-z0-9_-]{2,19}$/;

/** Names that would confuse people or collide with pages and roles. */
const reserved = new Set([
  'admin',
  'administrator',
  'api',
  'codeplatform',
  'contest',
  'contests',
  'help',
  'me',
  'mod',
  'moderator',
  'reviewer',
  'root',
  'settings',
  'support',
  'system',
  'users',
]);

export function usernameProblem(username: string): string | null {
  if (!usernamePattern.test(username)) {
    return 'Use 3 to 20 letters, digits, hyphens or underscores, starting with a letter.';
  }
  const lower = username.toLowerCase();
  // Deleted accounts are renamed to deleted-<random> (docs/data-model.md).
  if (reserved.has(lower) || lower.startsWith('deleted-')) return 'This username is reserved.';
  return null;
}
