import { defineConfig } from '@playwright/test';
import { frontendURL, stack } from './e2e/helpers/stack';

const frontendPort = Number(process.env.FRONTEND_PORT) || stack().frontendPort;

export default defineConfig({
  testDir: './screenshots',
  outputDir: './test-results/screenshots',
  globalSetup: './screenshots/seed.ts',
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  updateSnapshots: 'none',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { maxDiffPixels: 0, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/screenshots-report.json' }],
    ['html', { open: 'never', outputFolder: 'playwright-report/screenshots' }],
  ],
  use: {
    baseURL: frontendURL(frontendPort),
    browserName: 'chromium',
    locale: 'en-CA',
    timezoneId: 'America/Vancouver',
    colorScheme: 'light',
    deviceScaleFactor: 1,
  },
});
