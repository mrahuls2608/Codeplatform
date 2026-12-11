import { getDomain } from 'tldts';

/**
 * Free email providers. A company needs a work email (AC-ACC-1.2); a club with
 * one of these waits for an admin (AC-ACC-1.3). Matched on the main domain.
 */
export const publicProviders: ReadonlySet<string> = new Set([
  'aol.com',
  'gmail.com',
  'gmx.com',
  'googlemail.com',
  'hotmail.com',
  'icloud.com',
  'live.com',
  'mail.com',
  'me.com',
  'msn.com',
  'outlook.com',
  'outlook.in',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'tutanota.com',
  'yahoo.co.in',
  'yahoo.com',
  'yahoo.in',
  'yandex.com',
  'zoho.com',
  'zohomail.in',
]);

/**
 * The registrable domain of an email: `x@tech.acme.in` gives `acme.in`
 * (AC-ACC-5.1). Null when the address has no public suffix, such as `localhost`.
 */
export function mainDomain(email: string): string | null {
  const host = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  return getDomain(host, { allowPrivateDomains: false }) ?? null;
}

export const isPublicProvider = (domain: string): boolean => publicProviders.has(domain);
