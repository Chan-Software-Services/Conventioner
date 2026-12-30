import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Route } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, CsvImportPage } from './fixtures';
import { StartFromCsvPage } from './pages/StartFromCsvPage';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { marketScreenPath } from './helpers/marketScreens';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORPUS = join(HERE, '..', '..', 'back-end', 'tests', 'test_data', 'google_forms');

const FOCUS_HALO_OUTER_RING = 'rgba(119, 116, 116, 0.35)';

async function edges(panel: Locator): Promise<{ left: number; right: number }> {
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
}

test.describe('The upload steps are one', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the start's panels stand where the import's does", async ({
    authenticatedPage: page,
    request,
  }) => {
    const planned = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject(), intakeMode: 'csv' },
    );
    const importing = new CsvImportPage(page);
    await page.goto(marketScreenPath(planned.marketId, 'import'));
    const imported = await edges(importing.upload);
    expect(imported.right - imported.left).toBe(720);

    const start = new StartFromCsvPage(page);
    await start.open(planned.marketId);
    expect(await edges(start.refused)).toEqual(imported);

    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await start.open(marketId);
    expect(await edges(start.upload)).toEqual(imported);
    await expect(start.dropZone).toContainText('Any form tool or spreadsheet that exports CSV');

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/csv-proposal', async (route: Route) => {
      await held;
      await route.continue();
    });
    await start.chooseFile(join(CORPUS, 'five-day-grid.csv'));
    expect(await edges(start.reading)).toEqual(imported);
    release();
    await start.answerYear();
    await expect(start.ledger).toBeVisible();
  });

  test("Tab reaches the zone's input, the zone shows it, and Enter or Space opens the chooser", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    page.on('filechooser', () => {});
    const start = new StartFromCsvPage(page);
    await start.open(marketId);
    await expect(start.upload).toBeVisible();
    await expect(page.getByLabel('Drop your CSV here, or choose a file')).toBeAttached();

    await start.dropZone.evaluate((zone) => zone.closest('section')?.focus());
    for (let press = 0; press < 40; press++) {
      await page.keyboard.press('Tab');
      if (await start.fileInput.evaluate((input) => input === document.activeElement)) break;
    }
    await expect(start.fileInput).toBeFocused();
    const shadow = await start.dropZone.evaluate((zone) => getComputedStyle(zone).boxShadow);
    expect(shadow).toContain(FOCUS_HALO_OUTER_RING);

    for (const key of ['Enter', 'Space']) {
      const chooser = page.waitForEvent('filechooser');
      await page.keyboard.press(key);
      expect((await chooser).isMultiple(), `${key} opens a chooser for one file`).toBe(false);
    }
  });
});
