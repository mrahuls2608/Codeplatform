/** Pages that make no sense to come back to after signing in. */
const authPages = ['/signin', '/signup', '/signup/finish', '/forgot-password', '/reset-password'];

/**
 * The page to go to after signing in or up. Only paths on this site are
 * accepted, so a crafted link can't send anyone to another site
 * (docs/security.md, section 9). Anything else goes home.
 */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 2000) return '/';
  // `//host` and `/\host` are read by browsers as another site.
  if (value.startsWith('//') || value.startsWith('/\\')) return '/';
  // Control characters (tabs, newlines) are dropped by URL parsers and can hide `//`.
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/';

  const base = 'http://return-to.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return '/';
  }
  if (url.origin !== base) return '/';
  if (authPages.includes(url.pathname)) return '/';
  return `${url.pathname}${url.search}${url.hash}`;
}

/** A link to an auth page that brings the person back to `from` afterwards. */
export function authHref(page: '/signin' | '/signup', from: string | null | undefined): string {
  const target = safeReturnTo(from);
  return target === '/' ? page : `${page}?returnTo=${encodeURIComponent(target)}`;
}
