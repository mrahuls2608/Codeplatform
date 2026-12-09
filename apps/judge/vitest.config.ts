import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: {
          // Reference programs with expected verdicts. They need Linux with
          // isolate, so they run on the judge server or in its container.
          name: 'programs',
          include: ['tests/programs/**/*.test.ts'],
          testTimeout: 60_000,
        },
      },
    ],
  },
});
