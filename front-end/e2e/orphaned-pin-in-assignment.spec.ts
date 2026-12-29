import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { changeASettledPlan } from './helpers/settledPlanChanged';
import { SEED_MARKET_DATE } from './helpers/seeds';
import { marketScreenPath } from './helpers/marketScreens';

const plan = (count: number) => ({
  priority: [],
  marketDates: [{ date: SEED_MARKET_DATE }],
  tiers: [{ id: 1, name: 'Gold' }],
  locations: [{ name: 'Main Hall' }],
  sections: [
    { name: 'Hall A', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: 1, maxHalfTableProportionPerSection: 50 },
});

test('an orphaned pin is marked where the organizer looks, and holds Publish back', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const pinned = await request.put(`${BACKEND_URL}/markets/${marketId}/placements`, {
    data: {
      email: 'alice@example.com',
      date: SEED_MARKET_DATE,
      table_code: 'Hall A 5',
      table_choice: 'Full Table',
    },
  });
  expect(pinned.ok(), await pinned.text()).toBeTruthy();
  changeASettledPlan(marketId, plan(4));

  await page.goto(marketScreenPath(marketId, 'assignments'));
  const row = page.locator('[data-testid="tables-table-row"][data-table-code="Hall A 5"]');
  await expect(row.getByTestId('tables-orphaned')).toBeVisible();

  await page.goto(marketScreenPath(marketId, 'vendors'));
  await page.getByTestId('vendors-list-item').filter({ hasText: 'alice@example.com' }).click();
  await page.getByTestId('vendor-drawer-tab-assignments').click();
  await expect(page.getByTestId('vendor-date-card-orphaned')).toContainText(
    'no longer in the plan',
  );

  await page.getByTestId('vendors-detail-close').click();
  await expect(page.getByTestId('phase-transition-market_days')).toBeDisabled();
  await expect(page.getByTestId('phase-rail-next')).toContainText(
    'alice@example.com at Hall A 5 on 2099-05-01',
  );
  await expect(page.getByTestId('phase-rail-current')).toHaveText('Assignment');
});
