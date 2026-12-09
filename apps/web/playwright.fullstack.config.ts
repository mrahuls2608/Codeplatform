import { defineConfig, devices } from '@playwright/test';

/**
 * The full-stack test: the web app against the real API and PostgreSQL, to
 * prove the session cookie and the /api route work across the two apps.
 *
 * The API must already be running on 127.0.0.1:3101 with
 * APP_URL=http://127.0.0.1:3100 (CI's "Full-stack test" job starts it).
 * Build the web app with API_INTERNAL_URL=http://127.0.0.1:3101 first.
 */
export default defineConfig({
  testDir: 'tests/fullstack',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://127.0.0.1:3100', trace: 'off' },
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
    url: 'http://127.0.0.1:3100/healthz',
    reuseExistingServer: !process.env.CI,
    env: { PORT: '3100', HOSTNAME: '127.0.0.1', API_INTERNAL_URL: 'http://127.0.0.1:3101' },
  },
});
