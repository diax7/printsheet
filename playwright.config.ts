import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the built single file (dist/index.html), opened from disk exactly as
 * a user would, unless a test sets its own URL. Run `npm run e2e` (it builds first).
 * PRINTSHEET_URL points the suite at a deployed copy instead.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env['CI'] ? 2 : 4,
  retries: 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
});
