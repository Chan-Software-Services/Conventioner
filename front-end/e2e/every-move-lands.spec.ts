import { test, expect, TEST_USER, APP_API, CsvImportPage } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { publishResults, seedMarketWithVendors } from './helpers/seeds';
import { seedPhaseMarket, transitionMarket } from './helpers/seedPhaseMarket';
import { EXPORT_HEADERS, EXPORT_MAPPING, RESPONSES, exportOf } from './helpers/googleFormExport';

/**
 * A move on the rail lands where the next step's work is (E32/F01/S01).
 *
 * Each move used to change the phase and leave the organizer where they were: Begin review left
 * the import and its result on screen, Begin assignment left them on the applications, and Publish
 * never reached the door. The page each lands on is the guide's page for the phase entered.
 */
test.describe('Every move lands on its phase’s page', () => {
  test('the first import leaves its result for the review it began', async ({
    authenticatedPage: page,
  }) => {
    const seed = await seedApplicantMarket(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject(), intakeMode: 'csv' },
    );

    // A Google Form market's first import is its way into Review (E38/F04/S01): read the result,
    // then go to the review.
    const importPage = new CsvImportPage(page);
    await page.goto(marketScreenPath(seed.marketId, 'import'));
    await importPage.importCsv(
      exportOf(RESPONSES.nadia, RESPONSES.theo),
      EXPORT_HEADERS,
      EXPORT_MAPPING,
    );
    await expect(importPage.resultSummary).toContainText('2 new applications');
    await expect(page.getByTestId('import-result-in-review')).toBeVisible();
    await expect(page.getByTestId('phase-rail-current')).toHaveText(/Review/);

    await page.getByTestId('import-finish-button').click();

    await expect(page).toHaveURL(/\/applications$/, { timeout: 15000 });
    await expect(importPage.resultSummary).toHaveCount(0);
    await expect(importPage.view).toHaveCount(0);
    // On the review's All view, where the page opens (E38/F05/S01).
    await expect(page.getByTestId('applications-all-row')).toHaveCount(2);
  });

  test('Begin assignment lands on the assignment', async ({ authenticatedPage: page }) => {
    const seed = await seedMarketWithVendors(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
    );
    await transitionMarket(page.request, APP_API, TEST_USER.email, seed.marketId, 'applications');

    await page.goto(marketSetupPath(seed.marketId, 'applications'));
    await page.getByTestId('phase-transition-assignment').click();

    await expect(page).toHaveURL(/\/settings$/, { timeout: 15000 });
  });

  test('Publish lands at the door', async ({ authenticatedPage: page }) => {
    const seed = await seedAssignedMarket(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
    );
    await publishResults(page.request, APP_API, TEST_USER.email, seed.marketId);

    // Short enough that the result scrolls: the rail sticks, so Publish can be pressed from low on
    // the page, and the door must still open at its top.
    await page.setViewportSize({ width: 1440, height: 480 });
    await page.goto(marketScreenPath(seed.marketId, 'assignments'));
    await expect(page.getByTestId('phase-transition-market_days')).toBeVisible({ timeout: 15000 });
    const scrollDownAtOnce = () => {
      window.scrollTo({ top: 2000, behavior: 'instant' });
      return window.scrollY;
    };
    await expect.poll(() => page.evaluate(scrollDownAtOnce)).toBeGreaterThan(0);

    await page.getByTestId('phase-transition-market_days').click();
    await page.getByTestId('sweep-confirm-submit-button').click();

    await expect(page).toHaveURL(/\/attendance$/, { timeout: 15000 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('a move back lands on its phase’s page too', async ({ authenticatedPage: page }) => {
    const seed = await seedPhaseMarket(page.request, APP_API, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await transitionMarket(page.request, APP_API, TEST_USER.email, seed.marketId, 'applications');

    await page.goto(marketSetupPath(seed.marketId, 'applications'));
    await page.getByTestId('phase-rail-menu-button').click();
    await page.getByTestId('phase-transition-draft').click();

    await expect(page).toHaveURL(/\/setup$/, { timeout: 15000 });
  });
});
