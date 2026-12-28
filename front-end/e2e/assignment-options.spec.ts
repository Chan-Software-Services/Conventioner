import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { savePlan } from './helpers/savePlan';
import { SEED_MARKET_DATE } from './helpers/seeds';
import { marketSetupPath } from './helpers/marketScreens';

test('a blank ceiling runs with no ceiling, and both options are named fields', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { run: false },
  );
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: SEED_MARKET_DATE }],
    tiers: [{ id: 1, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      { name: 'Hall A', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count: 5 },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: 50 },
  });

  await page.goto(marketSetupPath(marketId, 'settings'));
  const ceiling = page.getByRole('spinbutton', { name: 'Max assignments per vendor' });
  const halves = page.getByRole('spinbutton', { name: /Max half table proportion/ });
  await expect(ceiling).toHaveValue('');
  await expect(ceiling).toHaveAttribute('placeholder', 'No ceiling');
  await expect(halves).toHaveValue('50');
  for (const input of [ceiling, halves]) {
    const border = await input.evaluate((el) => getComputedStyle(el).borderTopWidth);
    expect(parseFloat(border)).toBeGreaterThanOrEqual(1);
  }

  const run = page.getByTestId('market-setup-assign-button');
  await expect(run).toBeEnabled();
  await run.click();
  await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/assignments$`), { timeout: 15000 });

  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { market } = (await res.json()) as {
    market: {
      setupObject: { assignmentOptions: { maxAssignmentsPerVendor: number | null } };
      assignmentObject: { vendorAssignments?: unknown[] };
    };
  };
  expect(market.setupObject.assignmentOptions.maxAssignmentsPerVendor).toBeNull();
  expect(market.assignmentObject.vendorAssignments?.length).toBeGreaterThan(0);
});

test('a blank half-table share runs at the 30% default', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { run: false },
  );
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: SEED_MARKET_DATE }],
    tiers: [{ id: 1, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      { name: 'Hall A', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count: 5 },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
  });

  await page.goto(marketSetupPath(marketId, 'settings'));
  const halves = page.getByRole('spinbutton', { name: /Max half table proportion/ });
  await expect(halves).toHaveValue('');
  await expect(halves).toHaveAttribute('placeholder', '30% (default)');
  await expect(page.getByTestId('market-setup-assign-hint')).toHaveCount(0);

  const run = page.getByTestId('market-setup-assign-button');
  await expect(run).toBeEnabled();
  await run.click();
  await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/assignments$`), { timeout: 15000 });
});
