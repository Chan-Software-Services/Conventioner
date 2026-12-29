import { upcomingSaturday } from './helpers/upcoming';
import { getFormattedDate } from '../src/utils/utils';
import {
  test,
  expect,
  TEST_USER,
  BACKEND_URL,
  NewMarketPage,
  MarketSetupPage,
  CsvImportPage,
  ApplicationMonitorPage,
  ResultPage,
  VendorPage,
} from './fixtures';
import { vendorPagePath } from './helpers/marketScreens';
import { ensureTestOrg, marketNameToSlug } from './helpers/seeds';
import { createApplicantLoginChallenge } from './helpers/seedApplicantMarket';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';

const MARKET_DATES = [upcomingSaturday(0), upcomingSaturday(1)];
const TIER = 'Gold';
const LOCATION = 'Main Hall';
const SECTIONS = ['Riverside', 'Courtyard'];

const CSV_HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Which days can you attend?',
  'How many days do you want?',
  'Which tiers will you accept?',
  'Full or half table?',
  "Partner's email if sharing",
  'Rank the sections',
];

const CSV_MAPPING: Record<string, string> = {
  'Full Legal Name': 'essential_full_name',
  'Which days can you attend?': 'essential_available_dates',
  'How many days do you want?': 'essential_max_dates',
  'Which tiers will you accept?': 'essential_tier_preference',
  'Full or half table?': 'essential_table_choice',
  "Partner's email if sharing": 'essential_table_share_email',
  'Rank the sections': 'essential_section_ranking',
};

const WANTED = 'mira@kiln.test';
const ALSO_WANTED = 'sam@saltandpine.test';
const REJECTED = 'drew@offcuts.test';

const CSV = [
  CSV_HEADERS.join(','),
  `2026/05/02 9:14:03,${WANTED},Mira Kaplan,"${MARKET_DATES[0]}, ${MARKET_DATES[1]}",2,${TIER},full,,"${SECTIONS[0]}, ${SECTIONS[1]}"`,
  `2026/05/02 10:02:51,${ALSO_WANTED},Sam Oyelaran,${MARKET_DATES[0]},1,${TIER},full,,"${SECTIONS[1]}, ${SECTIONS[0]}"`,
  `2026/05/03 8:40:12,${REJECTED},Drew Whitfield,${MARKET_DATES[1]},1,${TIER},full,,"${SECTIONS[0]}, ${SECTIONS[1]}"`,
].join('\n');

test.describe('The MVP journey', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('an organizer creates a market, imports their vendors, approves them, and assigns tables', async ({
    authenticatedPage: page,
  }, testInfo) => {
    const marketName = `Journey E2E ${Date.now()}`;
    const newMarket = new NewMarketPage(page);
    const setup = new MarketSetupPage(page);
    const importPage = new CsvImportPage(page);
    const monitor = new ApplicationMonitorPage(page);
    const results = new ResultPage(page);

    await page.goto('/markets');
    await page.getByTestId('markets-create-button').click();
    await newMarket.waitForOverlay();
    await newMarket.selectFirstOrg();
    await newMarket.fillMarketName(marketName);
    await newMarket.choosePath('csv');
    await newMarket.clickSubmit();
    await page.getByTestId('start-from-csv-upload').getByRole('button', { name: 'Cancel' }).click();
    await newMarket.waitForSetupRedirect();

    await setup.waitForWizard();
    await expect(setup.currentPhase).toHaveText('Draft');

    await setup.addMarketDate(MARKET_DATES[0]);
    await setup.addMarketDate(MARKET_DATES[1]);
    await expect(page.getByTestId('setup-dates-date-display-1')).toHaveAttribute(
      'title',
      getFormattedDate(MARKET_DATES[1]) as string,
    );

    await setup.addTier(TIER, 0);
    await setup.addLocation(LOCATION, 0);
    await setup.addSection(SECTIONS[0], LOCATION, TIER, 2, 0);
    await setup.addSection(SECTIONS[1], LOCATION, TIER, 2, 1);
    await page.screenshot({ path: testInfo.outputPath('01-market-planned.png'), fullPage: true });

    await expect(page.getByTestId('phase-transition-applications')).toBeDisabled();
    await setup.decideOnReviewSetupAskingNothingOfTheirOwn('Draft from your Google Form');
    await expect(page).toHaveURL(/\/form(\?step=review)?$/);
    await expect(page.getByTestId('phase-rail-fix')).toHaveText('Import responses');
    await page.getByTestId('phase-rail-fix').click();
    await expect(page).toHaveURL(/\/import$/);
    await expect(setup.currentPhase).toHaveText('Draft');

    await expect(importPage.view).toBeVisible();
    await importPage.chooseFile(CSV);
    await importPage.mapColumns(CSV_HEADERS, CSV_MAPPING);
    await expect(importPage.allMapped).toBeVisible();

    await importPage.clickPreview();
    await expect(importPage.previewCounts).toContainText('3 of 3 rows');
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('3 new applications');
    await expect(setup.currentPhase).toHaveText('Review');
    await page.screenshot({ path: testInfo.outputPath('02-imported.png'), fullPage: true });

    await page.getByTestId('import-finish-button').click();
    await expect(page).toHaveURL(/\/applications$/);
    await monitor.switchTo();
    await monitor.waitForLoaded();
    await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);

    await expect(monitor.progress).toContainText('of 3 open');
    await expect(monitor.tally).toContainText('0 reviewed');
    await expect(monitor.answers).toBeVisible();
    expect((await monitor.queuedEmails()).sort()).toEqual([WANTED, ALSO_WANTED, REJECTED].sort());

    await monitor.approve(WANTED);
    await monitor.approve(ALSO_WANTED);
    await monitor.reject(REJECTED);
    await expect(monitor.done).toBeVisible();
    await expect(monitor.tally).toContainText('3 reviewed · 2 approved · 1 rejected');
    await page.screenshot({ path: testInfo.outputPath('03-reviewed.png'), fullPage: true });

    await setup.advancePhaseTo('assignment', 'Assignment');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(setup.assignPhaseHint).toBeHidden();
    await setup.setMaxAssignmentsPerVendor(2);
    await setup.setMaxHalfTableProportion(100);

    await setup.waitForAssignEnabled();
    await setup.clickAssign();
    await expect(setup.assignError).toBeHidden();

    await expect(page).toHaveURL(/\/assignments$/, { timeout: 15000 });
    await expect(results.strip).toBeVisible({ timeout: 15000 });
    await expect(results.occupiedSeats.first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: testInfo.outputPath('04-assigned.png'), fullPage: true });

    expect(await results.placementsFor(WANTED)).toEqual([
      expect.stringContaining(SECTIONS[0]),
      expect.stringContaining(SECTIONS[0]),
    ]);
    expect(await results.placementsFor(ALSO_WANTED)).toEqual([
      expect.stringContaining(SECTIONS[1]),
    ]);
    expect(await results.placementsFor(REJECTED)).toEqual([]);
  });

  test('an organizer opens applications, a vendor applies, is approved, and is placed', async ({
    authenticatedPage: page,
    browser,
  }) => {
    const marketName = `Journey Online E2E ${Date.now()}`;
    const newMarket = new NewMarketPage(page);
    const setup = new MarketSetupPage(page);
    const monitor = new ApplicationMonitorPage(page);
    const results = new ResultPage(page);
    const VENDOR = `ruth-${Date.now()}@bindery.test`;

    await page.goto('/markets');
    await page.getByTestId('markets-create-button').click();
    await newMarket.waitForOverlay();
    await newMarket.selectFirstOrg();
    await newMarket.fillMarketName(marketName);
    await newMarket.choosePath('form');
    await newMarket.clickSubmit();
    const marketId = await newMarket.waitForSetupRedirect();
    await setup.waitForWizard();
    await setup.addMarketDate(MARKET_DATES[0]);
    await setup.addTier(TIER, 0);
    await setup.addLocation(LOCATION, 0);
    await setup.addSection(SECTIONS[0], LOCATION, TIER, 2, 0);

    await setup.decideOnReviewSetupAskingNothingOfTheirOwn('Add your questions');
    await setup.advancePhaseTo('applications', 'Applications');
    await expect(page).toHaveURL(/\/applications$/);
    await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);

    const slug = marketNameToSlug(marketName);
    const vendorContext = await browser.newContext();
    await hideDevToolsPanel(vendorContext);
    const vendorPage = await vendorContext.newPage();
    const login = new VendorPage(vendorPage);
    await vendorPage.goto(vendorPagePath(slug));
    await login.requestCode(VENDOR);
    await expect(login.codeInput).toBeVisible();
    createApplicantLoginChallenge(marketId, VENDOR, '864213');
    await login.enterCode('864213');
    await login.applyButton.click();
    await expect(login.form).toBeVisible({ timeout: 30000 });
    await login.fullNameInput.fill('Ruth Abernathy');
    await login.tierCheckbox(MARKET_DATES[0], TIER).check();
    await login.maxDatesInput.fill('1');
    await login.tableChoiceRadio('full').check();
    await login.submit();
    await expect(login.form).toHaveCount(0, { timeout: 10000 });
    await vendorContext.close();

    await page.reload();
    await monitor.switchTo();
    await monitor.waitForLoaded();
    await monitor.approve(VENDOR);
    await expect(monitor.tally).toContainText('1 reviewed · 1 approved');

    await setup.advancePhaseTo('assignment', 'Assignment');
    await expect(page).toHaveURL(/\/settings$/);
    await setup.waitForAssignEnabled();
    await setup.clickAssign();
    await expect(page).toHaveURL(/\/assignments$/, { timeout: 15000 });
    await expect(results.occupiedSeats.first()).toBeVisible({ timeout: 10000 });
    expect(await results.placementsFor(VENDOR)).toEqual([expect.stringContaining(SECTIONS[0])]);
  });
});
