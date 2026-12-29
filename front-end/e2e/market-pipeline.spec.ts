import { getFormattedDate } from '../src/utils/utils';
import { savePlan } from './helpers/savePlan';
import { marketSetupPath } from './helpers/marketScreens';
import {
  test,
  expect,
  MarketSetupPage,
  ResultPage,
  BACKEND_URL,
  APP_API,
  TEST_USER,
  VendorPage,
} from './fixtures';
import { ensureTestOrg, loginViaApi, marketNameToSlug } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';
import { upcomingSaturday } from './helpers/upcoming';

const MARKET_DATE = upcomingSaturday();
import { forgetSignInAttempts, signInOnThePage } from './helpers/vendorSignIn';
import { MarketsPage } from './pages/MarketsPage';

test.describe('Market pipeline E2E', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('create market, configure, assign, view results, and publish', async ({
    authenticatedPage: page,
  }, testInfo) => {
    const marketName = `Pipeline E2E ${Date.now()}`;

    const ctx = page.request;
    await loginViaApi(ctx, APP_API, TEST_USER.email, TEST_USER.password);
    const orgsRes = await ctx.get(`${APP_API}/organizations`);
    const orgs = (await orgsRes.json()).organizations as { id: string }[];
    const orgId = orgs[0]?.id;
    if (!orgId) throw new Error('No organization found');

    const createRes = await ctx.post(`${APP_API}/markets`, {
      headers: {
        'Content-Type': 'application/json',
      },
      data: {
        name: marketName,
        creationDate: new Date().toISOString(),
        organizationId: orgId,
      },
    });
    if (!createRes.ok()) {
      throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
    }
    const { market_id: marketId } = (await createRes.json()) as { market_id: string };

    const VENDORS: Array<[string, string, string, string]> = [
      ['alice@example.com', 'Gold', 'full', ''],
      ['bob@example.com', 'Gold', 'full', ''],
      ['carol@example.com', 'Silver', 'half', ''],
      ['dave@example.com', 'Silver', 'half', 'carol@example.com'],
      ['eve@example.com', 'Gold', 'full', ''],
    ];
    const A_TABLE_FOR_EVERY_VENDOR_SEEDED = VENDORS.length;
    for (const [applicant, tier, tableChoice, shareWith] of VENDORS) {
      seedApprovedVendor(marketId, applicant, {
        dates: [MARKET_DATE],
        tiers: [tier],
        tableChoice,
        shareWith,
      });
    }

    const minimalSetup = {
      priority: [],
      marketDates: [],
      tiers: [],
      locations: [],
      sections: [],
      assignmentOptions: {
        maxAssignmentsPerVendor: null,
        maxHalfTableProportionPerSection: null,
      },
    };
    await savePlan(ctx, APP_API, TEST_USER.email, marketId, minimalSetup);

    await page.goto(marketSetupPath(marketId));

    const setupPage = new MarketSetupPage(page);
    await setupPage.waitForWizard();

    await setupPage.addMarketDate(MARKET_DATE);
    await expect(page.getByTestId('setup-dates-date-display-0')).toHaveAttribute(
      'title',
      getFormattedDate(MARKET_DATE) as string,
    );

    await setupPage.addTier('Gold', 0);
    await expect(page.getByTestId('setup-tier-name-input-0')).toBeVisible({ timeout: 5000 });

    await setupPage.addLocation('Main Hall', 0);

    await setupPage.addSection(
      'Gold Tables',
      'Main Hall',
      'Gold',
      A_TABLE_FOR_EVERY_VENDOR_SEEDED,
      0,
    );

    await setupPage.setMaxAssignmentsPerVendor(1);
    await setupPage.setMaxHalfTableProportion(100);

    await setupPage.decideOnReviewSetupAskingNothingOfTheirOwn('Draft from your Google Form');
    await setupPage.advancePhaseTo('applications', 'Review');
    await setupPage.advancePhaseTo('assignment', 'Assignment');

    await setupPage.waitForAssignEnabled();
    await setupPage.clickAssign();

    const assignError = page.getByTestId('market-setup-assign-error');
    await expect(assignError).toBeHidden();

    await expect(page).toHaveURL(/\/assignments$/, { timeout: 15000 });
    const resultsPage = new ResultPage(page);
    await expect(resultsPage.strip).toBeVisible({ timeout: 15000 });

    const summaryText = await resultsPage.strip.textContent();
    expect(summaryText).toContain('approved applicants assigned');
    expect(summaryText).toContain('table-days used');
    expect(summaryText).toContain('unassigned');
    expect(summaryText).toContain('satisfaction');
    await expect(page.getByText('share of the dates vendors asked for')).toBeVisible();

    await expect(resultsPage.downloadCsvButton).toBeVisible();
    await expect(page.getByTestId('assignment-results-done-button')).toHaveCount(0);
    await expect(page.getByTestId('assignment-results-back-button')).toHaveCount(0);

    await expect(page.getByTestId('market-pages-vendors')).toBeVisible();

    await page.screenshot({
      path: testInfo.outputPath('01-assignment-results-before-publish.png'),
      fullPage: true,
    });

    expect(marketId).toBeTruthy();

    await setupPage.publishResults(marketId);
    await page.goto(marketSetupPath(marketId));
    await setupPage.advancePhaseTo('market_days', 'Market Days');

    const slug = marketNameToSlug(marketName);
    const vendorPage = new VendorPage(page);
    await vendorPage.goto(slug);
    await expect(vendorPage.marketName).toHaveText(marketName);
    await page.screenshot({
      path: testInfo.outputPath('02-published-market-checkin.png'),
      fullPage: true,
    });

    const storedRes = await page.request.get(`${APP_API}/markets/${marketId}`);
    expect(storedRes.ok()).toBe(true);
    const { market: storedMarket } = (await storedRes.json()) as {
      market: { phase: string; isDraft: boolean };
    };
    expect(storedMarket.phase).toBe('market_days');
    expect(storedMarket.isDraft).toBe(false);

    const markets = new MarketsPage(page);
    await markets.goto();
    await markets.narrowTo(marketName);
    await markets.card(marketName).first().click();
    await page.waitForURL(/\/markets\/[^/]+\/attendance$/, { timeout: 10000 });
    await expect(page.getByTestId('page-not-found')).toHaveCount(0);
    await expect(page.getByTestId('market-bar-title')).toHaveText(marketName, { timeout: 10000 });

    forgetSignInAttempts();
    await vendorPage.goto(slug);
    await signInOnThePage(vendorPage, marketId, 'alice@example.com');
    await expect(vendorPage.status).toContainText('You have a table');
    await page.screenshot({
      path: testInfo.outputPath('03-checkin-after-publish.png'),
      fullPage: true,
    });
  });
});
