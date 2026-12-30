import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { VendorsPage } from './pages/VendorsPage';
import { marketScreenPath } from './helpers/marketScreens';
import { SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';
import { mongoEval } from './helpers/mongo';

const D1 = SEED_MARKET_DATE;
const D2 = '2099-05-02';
const D3 = '2099-05-03';
const GOLD = { id: 1, name: 'Gold' };

async function seedMarketWithLimits(request: APIRequestContext): Promise<string> {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const market = JSON.stringify(marketId);
  mongoEval(
    `db.applications.updateOne({ market_id: ${market}, applicant_email: 'alice@example.com' },
      { $set: { 'form_data.essential_available_dates': ${JSON.stringify([D1, D2, D3])},
                'form_data.essential_tier_preference': ${JSON.stringify({ [D1]: ['Gold'], [D2]: ['Gold'], [D3]: ['Gold'] })},
                'form_data.essential_max_dates': 1 } })`,
  );
  mongoEval(
    `db.applications.updateOne({ market_id: ${market}, applicant_email: 'bob@example.com' },
      { $set: { status: 'reviewer_rejected' } })`,
  );
  seedApprovedVendor(marketId, 'carol@example.com', { dates: [D1, D2, D3], tiers: ['Gold'] });

  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: D1 }, { date: D2 }, { date: D3 }],
    tiers: [GOLD],
    locations: [{ name: 'Main Hall' }],
    sections: [{ name: 'Hall A', location: { name: 'Main Hall' }, tier: GOLD, count: 4 }],
    assignmentOptions: { maxAssignmentsPerVendor: 2, maxHalfTableProportionPerSection: 50 },
  });
  for (const toPhase of ['applications', 'assignment']) {
    const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
      data: { toPhase },
    });
    expect(res.ok(), `to ${toPhase}: ${await res.text()}`).toBeTruthy();
  }
  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok(), await run.text()).toBeTruthy();
  return marketId;
}

test('Vendors lists every applicant, counts the run, and agrees with Assignments', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await seedMarketWithLimits(request);

  const vendors = new VendorsPage(page);
  await vendors.goto(marketId);
  await expect(vendors.vendorListItems).toHaveCount(3);
  await expect(page.getByTestId('vendors-summary')).toHaveText(/2\s+of\s+2\s+vendors assigned/);
  await expect(
    vendors.vendorListItems
      .filter({ hasText: 'bob@example.com' })
      .getByTestId('vendors-list-status'),
  ).toHaveText('Rejected');

  await page.goto(marketScreenPath(marketId, 'assignments'));
  await expect(page.getByTestId('result-approved-assigned')).toHaveText(
    /2\s+of\s+2\s+approved applicants assigned/,
  );
});

test("each vendor's dates are counted against the dates they could have had", async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await seedMarketWithLimits(request);

  const vendors = new VendorsPage(page);
  await vendors.goto(marketId);
  const count = (email: string) =>
    vendors.vendorListItems.filter({ hasText: email }).getByTestId('vendor-date-count');
  await expect(count('alice@example.com')).toHaveText('1 of 1 date');
  await expect(count('carol@example.com')).toHaveText('2 of 2 dates');
});

test('a date a vendor did not get says which limit stopped it, and offers no placing', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await seedMarketWithLimits(request);

  await page.goto(
    `${marketScreenPath(marketId, 'vendors')}?vendor=alice@example.com&vendorTab=assignments`,
  );
  const alice = page.getByTestId('vendors-detail-panel');
  await expect(alice.getByTestId('vendor-date-card-reason')).toHaveText([
    'Already has as many dates as they asked for',
    'Already has as many dates as they asked for',
  ]);
  await expect(alice.getByText('Assign them')).toHaveCount(0);

  await page.goto(
    `${marketScreenPath(marketId, 'vendors')}?vendor=carol@example.com&vendorTab=assignments`,
  );
  const carol = page.getByTestId('vendors-detail-panel');
  await expect(carol.getByTestId('vendor-date-card-reason')).toHaveText([
    'Already has as many dates as the market allows per vendor',
  ]);
  await expect(carol.getByText('Assign them')).toHaveCount(0);
});
