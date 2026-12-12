import { defineConfig, devices } from '@playwright/test';

const port = 3100;
/** The fake API (tests/support/fake-api.ts) and, in the full-stack test, the real one. */
const apiPort = 3101;
/** Nightly WebKit only: tests/support/https-proxy.ts in front of the web app. */
const httpsPort = 3443;

/**
 * Browser tests run against a production build (`pnpm build` first, with
 * API_INTERNAL_URL=http://127.0.0.1:3101 so /api reaches the fake API).
 * Chromium on every pull request; other browsers nightly (docs/testing.md).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.PLAYWRIGHT_CHROMIUM_PATH && {
          launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
        }),
      },
    },
    // Nightly (ALL_BROWSERS=1): Firefox and Safari's engine as well (NFR-7).
    ...(process.env.ALL_BROWSERS
      ? [
          { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
          // Over HTTPS like production: WebKit on Linux drops Secure cookies on HTTP.
          {
            name: 'webkit',
            use: {
              ...devices['Desktop Safari'],
              baseURL: `https://localhost:${httpsPort}`,
              ignoreHTTPSErrors: true,
            },
          },
        ]
      : []),
  ],
  webServer: [
    {
      command: 'node tests/support/fake-api.ts',
      url: `http://127.0.0.1:${apiPort}/readyz`,
      reuseExistingServer: !process.env.CI,
      env: { FAKE_API_PORT: String(apiPort) },
    },
    {
      command: 'pnpm start',
      url: `http://127.0.0.1:${port}/healthz`,
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: String(port),
        HOSTNAME: '127.0.0.1',
        SHOW_DESIGN_PAGES: 'true',
        API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
      },
    },
    ...(process.env.ALL_BROWSERS
      ? [
          {
            command: 'node tests/support/https-proxy.ts',
            port: httpsPort,
            reuseExistingServer: !process.env.CI,
            env: { WEB_PORT: String(port), HTTPS_PROXY_PORT: String(httpsPort) },
          },
        ]
      : []),
  ],
});
