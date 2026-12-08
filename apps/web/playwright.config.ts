import { defineConfig, devices } from '@playwright/test';

const port = 3100;

/**
 * Browser tests run against a production build (`pnpm build` first).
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
  ],
  webServer: {
    command: 'pnpm start',
    url: `http://127.0.0.1:${port}/healthz`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(port), HOSTNAME: '127.0.0.1', SHOW_DESIGN_PAGES: 'true' },
  },
});
