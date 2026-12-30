import { test as playwrightTest, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { LoginPage } from './pages/LoginPage';
import { settle } from './helpers/settle';
import { stack } from './helpers/stack';
import { startMongoSession } from './helpers/mongo';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';
import { signInFromSaved } from './helpers/savedSignIns';
import { withTheTestMap } from './helpers/testMap';
import {
  annotateANetworkChange,
  attachWhatTheBrowserSaid,
  watchTheBrowser,
} from './helpers/browserSaid';
import {
  attachWhatThePagesThrew,
  failForWhatThePagesThrew,
  failureForWhatThePagesThrew,
  watchTheBrowsersPages,
  type MayThrow,
  type Thrown,
  type ThrownRecord,
} from './helpers/pagesThrew';

const base = withTheTestMap(playwrightTest);

export const TEST_USER = {
  email: 'e2e@example.com',
  password: 'e2epassword123',
};

export const NO_ORG_USER = {
  email: 'e2e-noorg@example.com',
  password: 'e2enoorg123',
};

export const BACKEND_URL = process.env.BACKEND_URL || stack().backendURL;

export const APP_API = '/api';

async function login(page: Page, email: string, password: string) {
  await new LoginPage(page).signInToMarkets(email, password);
}

const AXE_OPTIONS = {
  runOnly: {
    type: 'tag' as const,
    values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
  },
  rules: {
    'color-contrast': { enabled: false },
    'landmark-one-main': { enabled: true },
    'landmark-no-duplicate-main': { enabled: true },
  },
};

async function expectAccessible(page: Page, state: string, { soft = false } = {}): Promise<void> {
  await settle(page);
  const { violations } = await new AxeBuilder({ page }).options(AXE_OPTIONS).analyze();
  (soft ? expect.soft : expect)(
    violations.flatMap((v) =>
      v.nodes.map((node) => `${v.id} (${v.impact}) ${node.target.join(' ')}`),
    ),
    `${state} has accessibility violations`,
  ).toEqual([]);
}

export const test = base.extend<
  {
    authenticatedPage: Page;
    pageSignedInByTheForm: Page;
    expectAccessible: (state: string, options?: { soft?: boolean }) => Promise<void>;
    whatThePagesThrew: () => ThrownRecord;
    mayThrow: MayThrow;
    errorsAlreadyNamed: Set<Thrown>;
  },
  { mongoSession: void }
>({
  mongoSession: [
    async ({}, use) => {
      await startMongoSession();
      await use();
    },
    { scope: 'worker', auto: true, timeout: 90_000 },
  ],
  page: async ({ page, whatThePagesThrew, mayThrow, errorsAlreadyNamed }, use, testInfo) => {
    await hideDevToolsPanel(page.context());
    const said = watchTheBrowser(page);
    await use(page);
    const thrown = failureForWhatThePagesThrew(whatThePagesThrew(), mayThrow, errorsAlreadyNamed);
    if (thrown || testInfo.status !== testInfo.expectedStatus) {
      const lines = said();
      await attachWhatTheBrowserSaid(testInfo, lines);
      annotateANetworkChange(testInfo, lines);
    }
    if (thrown) throw thrown;
  },
  authenticatedPage: async ({ page }, use) => {
    await signInFromSaved(page, TEST_USER);
    await use(page);
  },
  pageSignedInByTheForm: async ({ page }, use) => {
    await login(page, TEST_USER.email, TEST_USER.password);
    await use(page);
  },
  expectAccessible: async ({ page }, use) => {
    await use((state, options) => expectAccessible(page, state, options));
  },
  mayThrow: [{}, { option: true }],
  errorsAlreadyNamed: async ({}, use) => {
    await use(new Set());
  },
  whatThePagesThrew: [
    async ({ browser, mayThrow, errorsAlreadyNamed }, use, testInfo) => {
      const pages = watchTheBrowsersPages(browser, mayThrow);
      await use(pages.heard);
      pages.stop();
      await attachWhatThePagesThrew(testInfo, pages.heard());
      failForWhatThePagesThrew(pages.heard(), mayThrow, errorsAlreadyNamed);
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
export { LoginPage } from './pages/LoginPage';
export { MarketSetupPage } from './pages/MarketSetupPage';
export { ResultPage } from './pages/ResultPage';
export { NewMarketPage } from './pages/NewMarketPage';
export { VendorsPage } from './pages/VendorsPage';
export { TablesPage } from './pages/TablesPage';
export { AttendanceStatusPage } from './pages/AttendanceStatusPage';
export { OrganizationsPage } from './pages/OrganizationsPage';
export { ManageMarketPage } from './pages/ManageMarketPage';
export { PasswordResetPage } from './pages/PasswordResetPage';
export { ApplicationFormPage } from './pages/ApplicationFormPage';
export { VendorPage } from './pages/VendorPage';
export { CsvImportPage } from './pages/CsvImportPage';
export { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
