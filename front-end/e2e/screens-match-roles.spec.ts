import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath, oneByOnePath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import {
  loginViaApi,
  removeFromOrganization,
  seedPublishedMarketWithAssignments,
  type PublishedSeedResult,
} from './helpers/seeds';
import { MarketsPage } from './pages/MarketsPage';
import { TablesPage } from './pages/TablesPage';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { withUser } from './helpers/withUser';
import { ensureOrganizationAdmin, grantMarketRole } from './helpers/grantMarketRole';

const VIEWER = { email: 'e2e-role-viewer@example.com', password: 'e2epassword123' };
const EDITOR = { email: 'e2e-role-editor@example.com', password: 'e2epassword123' };
const ORG_ADMIN = { email: 'e2e-role-org-admin@example.com', password: 'e2epassword123' };

let marketId: string;

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  ensureVerifiedUser(EDITOR.email, EDITOR.password);
  ({ marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  ));
  await grantMarketRole(request, marketId, VIEWER, 'viewer');
  await grantMarketRole(request, marketId, EDITOR, 'editor');
});

test('a Viewer reads every market page and is offered nothing to change', async ({ browser }) => {
  await withUser(browser, VIEWER.email, VIEWER.password, async (page) => {
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('market-read-only')).toContainText('view this market', {
      timeout: 15000,
    });
    await expect(page.getByTestId('market-read-only')).toHaveCount(1);
    await expect(page.getByTestId('plan-setup-settled')).toContainText('The setup is settled');
    await expect(page.getByTestId('plan-card-dates').getByRole('button').first()).toBeDisabled();
    await expect(page.getByTestId('phase-rail')).toBeVisible();
    await expect(page.locator('[data-forward]')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-menu-button')).toHaveCount(0);

    await page.goto(marketScreenPath(marketId, 'assignments'));
    await expect(page.getByTestId('tables-seat-occupied').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('button.seat-button')).toHaveCount(0);
    await expect(page.getByTestId('market-read-only')).toContainText('view this market');

    await page.goto(oneByOnePath(marketId));
    await page.getByTestId('app-monitor-decided-open').click();
    await expect(page.getByTestId('app-monitor-decided-row').first()).toBeVisible();
    await expect(page.getByTestId('app-monitor-decided-reject-button')).toHaveCount(0);
    await expect(page.getByTestId('market-read-only')).toHaveCount(1);
  });
});

test('an Editor changes the seats, but neither decides nor moves a phase once assigning', async ({
  browser,
}) => {
  await withUser(browser, EDITOR.email, EDITOR.password, async (page) => {
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('plan-card-dates')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('plan-setup-settled')).toContainText('The setup is settled');
    await expect(page.getByTestId('market-read-only')).toHaveCount(0);
    await expect(page.locator('[data-forward]')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-menu-button')).toHaveCount(0);

    await page.goto(marketScreenPath(marketId, 'assignments'));
    await expect(page.locator('button.seat-button').first()).toBeVisible({ timeout: 15000 });

    await page.goto(oneByOnePath(marketId));
    await page.getByTestId('app-monitor-decided-open').click();
    await expect(page.getByTestId('app-monitor-decided-row').first()).toBeVisible();
    await expect(page.getByTestId('app-monitor-decided-reject-button')).toHaveCount(0);
    await expect(page.getByTestId('market-setup-applications-condition')).toHaveCount(0);
    await expect(page.getByTestId('applications-publish-button')).toHaveCount(0);
  });
});

test('an Editor of a Google Form market is offered no import, and told only an admin imports', async ({
  browser,
  request,
}) => {
  const importing = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject(), intakeMode: 'csv' },
  );
  await grantMarketRole(request, importing.marketId, EDITOR, 'editor');

  await withUser(browser, EDITOR.email, EDITOR.password, async (page) => {
    await page.goto(marketSetupPath(importing.marketId, 'applications'));
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft', { timeout: 15000 });
    await expect(page.getByTestId('phase-rail-fix')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-next')).toContainText(
      'The market is being planned. Read its plan on Market Setup.',
    );
    await expect(page.getByTestId('phase-rail-next')).not.toContainText('Import');
    await expect(page.getByTestId('phase-rail-next-link')).toHaveText('Go there');
    await page.goto(marketScreenPath(importing.marketId, 'import'));
    await expect(page.getByTestId('import-wrong-phase')).toContainText('not yours to do', {
      timeout: 15000,
    });
    await expect(page.getByTestId('import-upload')).toHaveCount(0);
  });
});

test.describe('a draft missing its dates, on a phone', () => {
  let draftId: string;

  test.beforeAll(async ({ request }) => {
    ({ marketId: draftId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject([]), intakeMode: 'csv' },
    ));
    await grantMarketRole(request, draftId, VIEWER, 'viewer');
    await grantMarketRole(request, draftId, EDITOR, 'editor');
  });

  test('a Viewer reads what they may do, and is led to read the plan', async ({ browser }) => {
    await withUser(browser, VIEWER.email, VIEWER.password, async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(marketScreenPath(draftId, 'tools'));
      await expect(page.getByTestId('phase-rail-next')).toContainText(
        'The market is being planned. Read its plan on Market Setup.',
        { timeout: 15000 },
      );
      await expect(page.getByTestId('phase-rail-next')).not.toContainText('Pick');
      await expect(page.getByTestId('phase-rail-next-link')).toHaveText('Go there');
      await expect(page.getByTestId('phase-rail-fix')).toHaveCount(0);
    });
  });

  test('an Editor is led to pick the dates on Market Setup', async ({ browser }) => {
    await withUser(browser, EDITOR.email, EDITOR.password, async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(marketScreenPath(draftId, 'tools'));
      const step = page.getByTestId('phase-rail-next-link');
      await expect(step).toHaveText('Pick market dates', { timeout: 15000 });
      await expect(page.getByTestId('phase-rail-fix')).toHaveCount(0);

      await step.click();
      await expect(page).toHaveURL(marketSetupPath(draftId, 'setup'));
      await expect(page.getByTestId('plan-card-dates')).toBeVisible({ timeout: 15000 });
    });
  });
});

test.describe('an organization admin with no role on the market', () => {
  let published: PublishedSeedResult;

  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(ORG_ADMIN.email, ORG_ADMIN.password);
    published = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await ensureOrganizationAdmin(request, BACKEND_URL, published.orgId, ORG_ADMIN);
  });

  test.afterAll(async ({ request }) => {
    if (!published) return;
    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await removeFromOrganization(request, BACKEND_URL, published.orgId, ORG_ADMIN.email);
  });

  test('swaps two seats on market day, and is offered what a market admin is', async ({
    browser,
  }) => {
    await withUser(browser, ORG_ADMIN.email, ORG_ADMIN.password, async (page) => {
      const tables = new TablesPage(page);
      await tables.goto(published.marketId);
      await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('market-read-only')).toHaveCount(0);

      const seats = page.getByTestId('tables-seat-occupied');
      await expect(seats.nth(1)).toBeVisible();
      const first = await tables.occupantOf(seats.nth(0));
      const second = await tables.occupantOf(seats.nth(1));
      const firstTable = await tables.tableCodeOf(seats.nth(0));
      const secondTable = await tables.tableCodeOf(seats.nth(1));
      await expect(seats.nth(0).getByTestId('tables-seat-change')).toBeVisible();
      await tables.change(seats.nth(0));
      await tables.swapWith(second);
      await expect(tables.dialog).toBeHidden();
      await expect(tables.row(firstTable).locator(`[data-vendor-email="${second}"]`)).toBeVisible();
      await expect(tables.row(secondTable).locator(`[data-vendor-email="${first}"]`)).toBeVisible();

      await expect(page.getByTestId('phase-rail-menu-button')).toBeVisible();

      const markets = new MarketsPage(page);
      await markets.goto();
      await markets.narrowTo(published.marketName);
      await expect(
        markets.card(published.marketName).getByTestId('market-card-manage-button'),
      ).toBeVisible({ timeout: 15000 });
    });
  });
});
