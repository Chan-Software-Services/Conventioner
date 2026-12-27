import { defineConfig } from '@playwright/test';
import suite from '../../playwright.config';

export default defineConfig({
  testDir: '.',
  testMatch: 'theScreens.tiles.ts',
  outputDir: '../../test-results/tiles',
  globalSetup: '../global-setup.ts',
  timeout: 0,
  expect: suite.expect,
  workers: 1,
  reporter: 'line',
  use: { baseURL: suite.use?.baseURL, ignoreHTTPSErrors: true },
});
