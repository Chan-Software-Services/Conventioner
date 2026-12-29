import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { StartFromCsvPage } from './pages/StartFromCsvPage';
import { MarketSetupPage } from './pages/MarketSetupPage';
import { UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS } from './helpers/finishStartedPlan';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { marketSetupPath } from './helpers/marketScreens';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = join(
  HERE,
  '..',
  '..',
  'back-end',
  'tests',
  'test_data',
  'google_forms',
  'five-day-grid.csv',
);

const DRAFTED = 'Drafted from five-day-grid.csv. No responses were imported.';

async function draftFromTheFile(page: import('@playwright/test').Page, marketId: string) {
  const flow = new StartFromCsvPage(page);
  await flow.open(marketId);
  await flow.chooseFile(FILE);
  await flow.answerYear(UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS['five-day-grid']);
  await flow.confirm.click();
  await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
}

test.describe('The landing after drafting from a Google Form', () => {
  test('a Google Form draft is told the import comes next and what it still waits on, once', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'csv' },
    );
    await draftFromTheFile(page, marketId);

    const setup = new MarketSetupPage(page);
    await expect(setup.draftedFrom).toHaveText(
      `${DRAFTED} Import them with Import responses, the next step at the top of the market's ` +
        'pages, once the market is ready. Still needed before the import: Add a location, ' +
        'Add tables, Decide what reviewers read first, Decide the automatic rejections.',
    );
    await expect(setup.draftedFromLinks).toHaveText([
      'Add a location',
      'Add tables',
      'Decide what reviewers read first',
      'Decide the automatic rejections',
    ]);
    const reviewSetup = `${marketSetupPath(marketId, 'form')}?step=review`;
    for (const [index, href] of [
      marketSetupPath(marketId),
      marketSetupPath(marketId),
      reviewSetup,
      reviewSetup,
    ].entries()) {
      await expect(setup.draftedFromLinks.nth(index)).toHaveAttribute('href', href);
    }
    await expect(setup.draftedFrom).not.toContainText('Applications tab');

    await page.reload();
    await expect(page.getByTestId('form-steps')).toBeVisible();
    await expect(setup.draftedFrom).toHaveCount(0);
  });

  test('following a link goes to Market Setup, and the Questions tab is quiet after', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'csv' },
    );
    await draftFromTheFile(page, marketId);

    const setup = new MarketSetupPage(page);
    await setup.draftedFromLinks.filter({ hasText: 'Add a location' }).click();
    await expect(page).toHaveURL(marketSetupPath(marketId));
    await expect(setup.locationAddButton).toBeVisible();
    await expect(setup.draftedFrom).toHaveCount(0);

    await setup.formTab.click();
    await expect(page.getByTestId('form-steps')).toBeVisible();
    await expect(setup.draftedFrom).toHaveCount(0);
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
    await expect(page.getByTestId('form-steps')).toBeVisible();
    await expect(setup.draftedFrom).toHaveCount(0);
  });

  test("a decision's link opens Review setup from the Questions tab it is read on", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'csv' },
    );
    await draftFromTheFile(page, marketId);

    const setup = new MarketSetupPage(page);
    await setup.draftedFromLinks.filter({ hasText: 'Decide what reviewers read first' }).click();
    await expect(page).toHaveURL(/\/form\?step=review$/);
    await expect(page.getByTestId('review-highlights-undecided')).toBeVisible();
    await expect(setup.draftedFrom).toHaveCount(0);
  });

  test('a market whose vendors apply on its page is told only what the file drafted', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form' },
    );
    await draftFromTheFile(page, marketId);

    const setup = new MarketSetupPage(page);
    await expect(setup.draftedFrom).toHaveText(DRAFTED);
    await expect(setup.draftedFromLinks).toHaveCount(0);
  });
});
