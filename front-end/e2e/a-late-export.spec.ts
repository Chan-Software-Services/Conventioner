import {
  test,
  expect,
  TEST_USER,
  APP_API,
  CsvImportPage,
  ApplicationMonitorPage,
} from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { EXPORT_HEADERS, EXPORT_MAPPING, RESPONSES, exportOf } from './helpers/googleFormExport';

test.describe('A late export', () => {
  test('comes in by Redo import, keeps every verdict, and adds only what is new', async ({
    authenticatedPage: page,
  }) => {
    const seed = await seedApplicantMarket(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject(), intakeMode: 'csv' },
    );
    const importPage = new CsvImportPage(page);
    const monitor = new ApplicationMonitorPage(page);

    async function importExport(csv: string) {
      await expect(importPage.view).toBeVisible({ timeout: 15000 });
      await importPage.importCsv(csv, EXPORT_HEADERS, EXPORT_MAPPING);
    }

    await page.goto(marketScreenPath(seed.marketId, 'import'));
    await importExport(exportOf(RESPONSES.nadia, RESPONSES.theo));
    await expect(importPage.resultSummary).toContainText('Imported 2 new applications');
    await page.getByTestId('import-finish-button').click();
    await expect(page).toHaveURL(/\/applications$/, { timeout: 15000 });
    await monitor.switchTo();
    await monitor.waitForLoaded();
    await monitor.approve('nadia@ember.test');
    await monitor.reject('theo@thistle.test');
    await expect(monitor.tally).toContainText('2 reviewed · 1 approved · 1 rejected');

    await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Review');
    await expect(page.getByTestId('phase-transition-assignment')).toBeVisible();
    await page.getByTestId('phase-rail-menu-button').click();
    const redo = page.getByTestId('phase-rail-action-redo-import');
    await expect(redo).toHaveText('Redo import');
    await redo.click();

    await expect(page).toHaveURL(/\/import$/, { timeout: 15000 });
    await expect(page.getByTestId('import-what-it-does')).toContainText('whole responses file');
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Review');

    await importExport(exportOf(RESPONSES.nadiaMoved, RESPONSES.theo, RESPONSES.ines));
    await expect(importPage.resultSummary).toHaveText(
      'Imported 1 new application, updated 1. 1 unchanged.',
    );

    await expect(page.getByTestId('import-result-in-review')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Review');
    await page.getByTestId('import-finish-button').click();
    await expect(page).toHaveURL(/\/applications$/, { timeout: 15000 });
    await monitor.switchTo();
    await monitor.waitForLoaded();

    await expect(monitor.progress).toContainText('of 2 open');
    expect((await monitor.queuedEmails()).sort()).toEqual(['ines@loom.test', 'nadia@ember.test']);
    await expect(monitor.tally).toContainText('1 reviewed · 0 approved · 1 rejected');
    await monitor.openDecided();
    await expect(monitor.decidedStatusOf('theo@thistle.test')).toHaveText('Rejected');
  });
});
