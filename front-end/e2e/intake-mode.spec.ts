import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import {
  createApplicantLoginChallenge,
  seedApplicantMarket,
  type ApplicantMarketSeed,
} from './helpers/seedApplicantMarket';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { marketPagePath, vendorPagePath } from './helpers/marketScreens';
import type { Page } from '@playwright/test';

const SCREENSHOT_DIR = 'e2e-screenshots/intake-mode';
const UNKNOWN_SLUG = 'no-such-market-at-all';
const SIGNED_IN_VENDOR = 'signed-in-vendor@example.com';

async function finalPath(page: Page, slug: string, suffix: string): Promise<string> {
  await page.goto(`/${slug}${suffix}`);
  await page.waitForLoadState('networkidle');
  return new URL(page.url()).pathname.split(slug).join('<slug>');
}

const PAGE_SUFFIXES = ['', '/vendor'];

test.describe('Intake mode - a CSV market has no public applicant surface', () => {
  let csvMarket: ApplicantMarketSeed;

  test.beforeAll(async ({ request }) => {
    csvMarket = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'csv' },
    );
  });

  for (const suffix of PAGE_SUFFIXES) {
    test(`/<slug>${suffix} lands a stranger where an unknown market lands them`, async ({
      page,
    }) => {
      const gated = await finalPath(page, csvMarket.marketSlug, suffix);
      const absent = await finalPath(page, UNKNOWN_SLUG, suffix);

      expect(gated).toBe(absent);
    });
  }

  test('its vendor page says the page does not exist, rather than naming it or taking an address', async ({
    page,
  }) => {
    for (const slug of [csvMarket.marketSlug, UNKNOWN_SLUG]) {
      await page.goto(vendorPagePath(slug));
      await expect(page.getByTestId('vendor-page-not-found')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('vendor-page-market-name')).toHaveCount(0);
      await expect(page.getByTestId('vendor-sign-in-email-input')).toHaveCount(0);
    }

    await page.goto(vendorPagePath(csvMarket.marketSlug));
    await expect(page.getByTestId('vendor-page-not-found')).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01-csv-market-home.png`, fullPage: true });
  });

  test('its market page says the page does not exist, rather than naming it or calling for applications', async ({
    page,
  }) => {
    for (const slug of [csvMarket.marketSlug, UNKNOWN_SLUG]) {
      await page.goto(marketPagePath(slug));
      await expect(page.getByTestId('market-page-not-found')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('market-page-name')).toHaveCount(0);
      await expect(page.getByTestId('market-page-call')).toHaveCount(0);
      await expect(page.getByTestId('market-page-notice')).toHaveCount(0);
    }
  });

  test('its vendors still reach their page, where they check in, once it runs', async ({
    page,
    request,
  }) => {
    const running = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.goto(vendorPagePath(running.marketSlug));

    await expect(page.getByTestId('vendor-page-market-name')).toHaveText(running.marketName, {
      timeout: 10000,
    });
    await expect(page.getByTestId('vendor-sign-in-email-input')).toBeVisible();

    await page.screenshot({ path: `${SCREENSHOT_DIR}/02-csv-market-checkin.png`, fullPage: true });
  });
});

test.describe('Intake mode - a form market keeps its applicant surface', () => {
  let formMarket: ApplicantMarketSeed;

  test.beforeAll(async ({ request }) => {
    formMarket = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
  });

  test('its vendor page names the market and asks for an email address', async ({ page }) => {
    await page.goto(vendorPagePath(formMarket.marketSlug));

    await expect(page.getByTestId('vendor-page-market-name')).toHaveText(formMarket.marketName, {
      timeout: 10000,
    });
    await expect(page.getByTestId('vendor-sign-in-email-input')).toBeVisible();
    await expect(page.getByTestId('vendor-page-not-found')).toHaveCount(0);

    await page.screenshot({ path: `${SCREENSHOT_DIR}/03-form-market-home.png`, fullPage: true });
  });
});

test.describe('Intake mode - a market that stops serving applicants', () => {
  test('reads to a vendor already signed in as it reads to a stranger', async ({
    page,
    request,
  }) => {
    const market = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const login = new VendorPage(page);
    await page.goto(vendorPagePath(market.marketSlug));
    await login.requestCode(SIGNED_IN_VENDOR);
    createApplicantLoginChallenge(market.marketId, SIGNED_IN_VENDOR, '531642');
    await login.enterCode('531642');
    await expect(login.signedInAs).toBeVisible();

    const back = await request.post(`${BACKEND_URL}/markets/${market.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'draft' },
    });
    expect(back.ok(), await back.text()).toBeTruthy();

    await page.goto(vendorPagePath(market.marketSlug));
    await expect(page.getByTestId('page-not-found')).toBeVisible();
    await expect(page.getByText('Check your connection')).toHaveCount(0);
  });
});
