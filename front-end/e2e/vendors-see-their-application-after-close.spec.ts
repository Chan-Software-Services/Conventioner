import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import { vendorPagePath } from './helpers/marketScreens';
import {
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { seedApplicationWithStatus } from './helpers/seedPhaseMarket';

const DATE = '2099-08-01';
const VENDOR = 'returning-vendor@example.com';
const CODE = '864213';

async function post(request: APIRequestContext, path: string, data: object = {}) {
  const res = await request.post(`${BACKEND_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    data,
  });
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
}

test('after results are published and applications close, a vendor still reads their outcome', async ({
  page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  seedApprovedVendor(market.marketId, VENDOR, {
    dates: [DATE],
    tiers: ['Gold'],
    sections: ['Main Hall', 'Garden'],
    extra: { business_name: 'Returning Ceramics', product_type: 'Mugs' },
  });
  const TURNED_AWAY = 'turned-away@example.com';
  seedApplicationWithStatus(market.marketId, 'reviewer_rejected', TURNED_AWAY);
  for (const toPhase of ['assignment']) {
    await post(request, `/markets/${market.marketId}/transition`, { toPhase });
  }
  await post(request, `/markets/${market.marketId}/assignment`);
  await post(request, `/markets/${market.marketId}/publish-results`);

  const login = new VendorPage(page);
  await page.goto(vendorPagePath(market.marketSlug));
  await expect(page.getByTestId('vendor-page-market-name')).toHaveText(market.marketName);
  await login.requestCode(VENDOR);
  createApplicantLoginChallenge(market.marketId, VENDOR, CODE);
  await login.enterCode(CODE);

  await expect(page.getByTestId('vendor-page-status')).toContainText('You have a table');
  await expect(page.getByTestId('vendor-page-seats')).toContainText('August 1, 2099');
  await expect(page.getByTestId('vendor-page-answers')).toContainText('Returning Ceramics');

  await page.getByTestId('vendor-page-sign-out-btn').click();
  await expect(login.emailInput).toBeVisible();
  await page.goto(vendorPagePath(market.marketSlug));
  await login.requestCode(TURNED_AWAY);
  createApplicantLoginChallenge(market.marketId, TURNED_AWAY, CODE);
  await login.enterCode(CODE);
  const status = page.getByTestId('vendor-page-status');
  await expect(status).toContainText('You did not get assigned');
  await expect(status).not.toContainText(/reject|accepted/i);
  await expect(page.getByTestId('vendor-page-seats')).toHaveCount(0);
});
