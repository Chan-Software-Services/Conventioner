import { defineConfig, devices } from '@playwright/test';
import { frontendURL, stack } from './e2e/helpers/stack';
import { serialSpecs } from './e2e/serialSpecs';

const BASE_PORT = parseInt(process.env.FRONTEND_PORT ?? '', 10) || stack().frontendPort;

const ciReporters = [
  ['list'] as const,
  ['html', { open: 'never' }] as const,
  ['json', { outputFile: process.env.E2E_JSON_OUTPUT ?? 'test-results/results.json' }] as const,
];

function workers(value: string | undefined): number {
  const count = Number(value);
  return Number.isInteger(count) && count > 0 ? count : 1;
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  failOnFlakyTests: !!process.env.CI,
  workers: workers(process.env.E2E_WORKERS),
  preserveOutput: process.env.CI ? 'always' : 'failures-only',
  reporter: process.env.CI
    ? ciReporters
    : [['list'] as const, ['html', { open: 'never' }] as const],
  use: {
    baseURL: frontendURL(BASE_PORT),
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure-and-retries',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium-serial',
      testMatch: serialSpecs,
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium',
      testIgnore: serialSpecs,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'echo "Web server is managed externally (docker compose)"',
    port: BASE_PORT,
    reuseExistingServer: true,
  },
});
