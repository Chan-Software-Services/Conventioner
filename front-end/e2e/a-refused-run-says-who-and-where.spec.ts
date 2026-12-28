import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketSetupPath } from './helpers/marketScreens';
import { SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';
import { transitionMarket } from './helpers/seedPhaseMarket';

const GOLD = { id: 1, name: 'Gold' };

test('the refusal names each applicant, and each name opens their application', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  seedApprovedVendor(marketId, 'unfinished@example.com', { dates: [], tiers: ['Gold'] });
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: SEED_MARKET_DATE }],
    tiers: [GOLD],
    locations: [{ name: 'Main Hall' }],
    sections: [{ name: 'Hall A', location: { name: 'Main Hall' }, tier: GOLD, count: 5 }],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: 50 },
  });
  for (const phase of ['applications', 'assignment']) {
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, phase);
  }

  await page.goto(marketSetupPath(marketId, 'settings'));
  await page.getByTestId('market-setup-assign-button').click();

  const banner = page.getByTestId('market-setup-assign-error');
  await expect(banner).toContainText(
    '1 approved application cannot be assigned until its answers are complete',
  );
  await expect(banner).not.toContainText('application(s)');
  const named = banner.getByTestId('market-setup-assign-incomplete');
  await expect(named).toHaveCount(1);
  await expect(named).toContainText('unfinished@example.com');
  await expect(named).toContainText('Available dates');

  await named.getByRole('link', { name: 'unfinished@example.com' }).click();
  await expect(page).toHaveURL(/\/applications\?application=/);
  const row = page
    .getByTestId('app-monitor-decided-row')
    .filter({ hasText: 'unfinished@example.com' });
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/named/);
  await expect(row).toBeInViewport();
});
