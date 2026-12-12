import { defineConfig } from 'vitest/config';

/** Load tests (docs/testing.md, section 6). Run with `pnpm test:load`. */
export default defineConfig({
  test: {
    name: 'load',
    include: ['tests/load/**/*.test.ts'],
    globalSetup: ['tests/support/global-setup.ts'],
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
