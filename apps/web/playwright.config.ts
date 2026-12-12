import { defineConfig, devices } from '@playwright/test';

const port = 3100;
/** The fake API (tests/support/fake-api.ts) and, in the full-stack test, the real one. */
const apiPort = 3101;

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
          // WebKit treats http://localhost as secure for the Secure session cookie; 127.0.0.1 failed.
          {
            name: 'webkit',
            use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${port}` },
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
  ],
});
