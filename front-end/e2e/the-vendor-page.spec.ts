import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, MarketSetupPage, VendorPage } from './fixtures';
import {
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
  type ApplicantMarketSeed,
} from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { marketPagePath, marketSetupPath, vendorPagePath } from './helpers/marketScreens';

const DATE = '2099-08-01';
const CODE = '642097';

async function post(request: APIRequestContext, path: string, data: object = {}) {
  const res = await request.post(`${BACKEND_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    data,
  });
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
}

async function marketWithAVendor(request: APIRequestContext, vendor: string) {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  seedApprovedVendor(market.marketId, vendor, {
    dates: [DATE],
    tiers: ['Gold'],
    sections: ['Main Hall', 'Garden'],
    fullName: 'Riley Fixture',
    extra: { business_name: 'Fixture Prints', product_type: 'Prints' },
  });
  return market;
}

async function signIn(page: Page, market: ApplicantMarketSeed, vendor: string) {
  const vendorPage = new VendorPage(page);
  await vendorPage.goto(market.marketSlug);
  await expect(vendorPage.marketName).toHaveText(market.marketName);
  await expect(vendorPage.emailStep).toBeVisible();
  await vendorPage.requestCode(vendor);
  createApplicantLoginChallenge(market.marketId, vendor, CODE);
  await vendorPage.enterCode(CODE);
  return vendorPage;
}

async function fitsTheWindow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, 'the page runs past the window').toBeLessThanOrEqual(0);
}

for (const [label, viewport] of [
  ['a laptop', { width: 1280, height: 800 }],
  ['a phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`on ${label}`, () => {
    test.use({ viewport });

    test('a vendor signs in at the market\'s address, reads "Submitted", then their table once published', async ({
      page,
      request,
    }) => {
      const vendor = `vendor-page-${viewport.width}-${Date.now()}@example.com`;
      const market = await marketWithAVendor(request, vendor);

      const vendorPage = await signIn(page, market, vendor);
      await expect(page).toHaveURL(new RegExp(`${vendorPagePath(market.marketSlug)}$`));
      await expect(vendorPage.signedInAs).toContainText('Riley Fixture');
      await expect(vendorPage.signedInAs).toContainText(vendor);
      await expect(vendorPage.status).toContainText('Submitted');
      await expect(vendorPage.answers).toContainText('Fixture Prints');
      await expect(vendorPage.editButton).toBeVisible();
      await fitsTheWindow(page);

      await vendorPage.editButton.click();
      await expect(vendorPage.input('business_name')).toHaveValue('Fixture Prints');
      await expect(page).toHaveURL(new RegExp(`${vendorPagePath(market.marketSlug)}$`));
      await fitsTheWindow(page);
      await vendorPage.cancelButton.click();
      await expect(vendorPage.form).toHaveCount(0);

      await post(request, `/markets/${market.marketId}/transition`, { toPhase: 'assignment' });
      await post(request, `/markets/${market.marketId}/assignment`);
      await page.reload();
      await expect(vendorPage.status).toContainText('Submitted');
      await expect(vendorPage.status).not.toContainText('table');
      await expect(vendorPage.editButton).toHaveCount(0);

      await post(request, `/markets/${market.marketId}/publish-results`);
      await page.reload();
      await expect(vendorPage.status).toContainText('You have a table');
      await expect(vendorPage.seats).toContainText('August 1, 2099');
      await expect(vendorPage.answers).toContainText('Fixture Prints');
      await fitsTheWindow(page);

      await vendorPage.signOutButton.click();
      await expect(vendorPage.emailInput).toBeVisible();
      await page.reload();
      await expect(vendorPage.emailInput).toBeVisible();
      await expect(vendorPage.status).toHaveCount(0);
    });
  });
}

test('Publish results says vendors read it on the vendor page, and gives its address', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await marketWithAVendor(request, `publish-telling-${Date.now()}@example.com`);
  await post(request, `/markets/${market.marketId}/transition`, { toPhase: 'assignment' });
  await post(request, `/markets/${market.marketId}/assignment`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(marketSetupPath(market.marketId, 'applications'));
  await expect(page.getByTestId('applications-publish-hint')).toHaveText(
    "Vendors read whether they have a table on the market's vendor page. No email is sent.",
  );
  const chip = page.getByTestId('phase-rail-vendor-page');
  await expect(chip).toContainText('Vendor page');
  await expect(page.getByTestId('phase-rail-vendor-page-link')).toHaveAttribute(
    'href',
    new RegExp(`${vendorPagePath(market.marketSlug)}$`),
  );

  const setup = new MarketSetupPage(page);
  const confirm = await setup.openPublishResults(market.marketId);
  await expect(confirm.getByTestId('publish-results-telling')).toHaveText(
    "Vendors read their result on the market's vendor page. No email is sent, so share the page's address with them.",
  );
  const address = confirm.getByTestId('publish-results-address-url');
  await expect(address).toHaveText(new RegExp(`${vendorPagePath(market.marketSlug)}$`));
  const url = (await address.textContent()) ?? '';
  await expect(address).toHaveAttribute('href', url);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await confirm.getByTestId('publish-results-address-copy').click();
  await expect(confirm.getByTestId('publish-results-address-copy')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

  await setup.confirmPublishResults();

  await page.goto(new URL(url).pathname);
  await expect(page.getByTestId('vendor-page-market-name')).toBeVisible({ timeout: 15000 });
});

test("the form's old address is a page that is not there, even while the market takes applications", async ({
  page,
  request,
}) => {
  const market = await marketWithAVendor(request, `old-apply-${Date.now()}@example.com`);
  for (const address of [
    `${marketPagePath(market.marketSlug)}/apply`,
    `${vendorPagePath(market.marketSlug)}/apply`,
  ]) {
    await page.goto(address);
    await expect(page.getByTestId('page-not-found')).toBeVisible();
    await expect(page.getByTestId('apply-form')).toHaveCount(0);
    await expect(page.getByTestId('vendor-sign-in-email-input')).toHaveCount(0);
  }
});
