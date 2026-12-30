import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { ensureTestOrg } from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { marketSetupPath } from './helpers/marketScreens';
import { MarketSetupPage } from './pages/MarketSetupPage';

test.describe('The assignment rules close with the assignment', () => {
  let marketId: string;

  test.beforeEach(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  test('publishing results settles the rules, and they stay settled at the door', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketSetupPath(marketId, 'settings'));
    const maxPerVendor = page.getByTestId('setup-options-max-assignments-input');
    await expect(maxPerVendor).toBeEnabled({ timeout: 15000 });
    await expect(page.getByTestId('priority-add-rule')).toBeVisible();
    await expect(page.getByTestId('assignment-rules-settled')).toHaveCount(0);

    await new MarketSetupPage(page).publishResults(marketId);
    await page.goto(marketSetupPath(marketId, 'settings'));
    await expect(maxPerVendor).toBeDisabled({ timeout: 15000 });
    await expect(page.getByTestId('assignment-rules-settled')).toContainText('settled');

    await page.getByTestId('phase-transition-market_days').click();
    await page.getByTestId('sweep-confirm-submit-button').click();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Market Days', {
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/attendance$/);
    await page.getByTestId('market-bar-tab-assignment').click();
    await page.getByTestId('market-pages-settings').click();

    await expect(maxPerVendor).toBeDisabled();
    await expect(page.getByTestId('setup-options-max-proportion-input')).toBeDisabled();
    await expect(page.getByTestId('priority-add-rule')).toHaveCount(0);
    await expect(page.getByTestId('assignment-rules-settled')).toContainText('settled');
    await expect(page.getByTestId('market-setup-assign-phase-hint')).toHaveCount(0);
  });
});
