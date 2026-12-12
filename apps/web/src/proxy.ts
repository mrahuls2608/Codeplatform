import { NextResponse, type NextRequest } from 'next/server';

/**
 * Content Security Policy with a fresh nonce per request (docs/security.md,
 * section 9). Inline styles are allowed because the math and editor libraries
 * need them; scripts only run with the nonce. Razorpay's checkout script is
 * added by our own (nonced) code, which 'strict-dynamic' allows.
 */
export function buildContentSecurityPolicy(
  nonce: string,
  isDev: boolean,
  /** The page was served over HTTPS (Caddy says so in X-Forwarded-Proto). */
  https = true,
): string {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'`,
    // Razorpay Checkout opens its payment form in a frame from these hosts.
    `frame-src https://api.razorpay.com https://checkout.razorpay.com`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    // Only on HTTPS pages: on a plain-HTTP page (local tests) WebKit would
    // rewrite every script to https and load none of them.
    ...(isDev || !https ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const https =
    request.headers.get('x-forwarded-proto') === 'https' || request.nextUrl.protocol === 'https:';
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === 'development', https);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the API, static files, or the health check.
      source: '/((?!api|_next/static|_next/image|healthz|favicon.ico|icon.svg).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
