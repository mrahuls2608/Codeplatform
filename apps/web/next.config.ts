import type { NextConfig } from 'next';
import { loadServerEnv } from './src/env';

const env = loadServerEnv();

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,

  headers() {
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders }]);
  },

  /**
   * The browser always talks to one origin. In production the public entry
   * point routes /api to the API; this rewrite does the same in development
   * and anywhere the web app is the entry point.
   */
  rewrites() {
    return Promise.resolve([
      { source: '/api/:path*', destination: `${env.API_INTERNAL_URL}/api/:path*` },
    ]);
  },
};

export default nextConfig;
