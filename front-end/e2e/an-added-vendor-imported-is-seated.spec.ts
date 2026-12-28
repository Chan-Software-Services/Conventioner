import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { CsvImportPage } from './pages/CsvImportPage';
import { marketScreenPath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { ensureTestOrg, SEED_MARKET_DATE } from './helpers/seeds';

const VENDOR = 'walk.in@example.com';
const HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Business name',
  'Which days can you attend?',
  'Full or half table?',
  'Which tiers will you accept?',
];
const MAPPING: Record<string, string> = {
  'Full Legal Name': 'essential_full_name',
  'Business name': 'business_name',
  'Which days can you attend?': 'essential_available_dates',
  'Full or half table?': 'essential_table_choice',
  'Which tiers will you accept?': 'essential_tier_preference',
};
const FILE = [
  HEADERS.join(','),
  `2099/01/02 9:14:03,${VENDOR},Walk-in Wares,Kiln & Co,${SEED_MARKET_DATE},full,Gold`,
].join('\n');

test.beforeEach(async ({ request }) => {
  await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
});

test('an added vendor imported after Back to review stays approved and is given a table', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );

  await page.goto(marketScreenPath(marketId, 'vendors'));
  await page.getByTestId('vendors-add-button').click();
  const dialog = page.getByTestId('add-vendor-window');
  await dialog.getByTestId('add-vendor-name-input').fill('Walk-in Wares');
  await dialog.getByTestId('add-vendor-email-input').fill(VENDOR);
  await dialog.getByTestId('add-vendor-submit-button').click();
  await expect(dialog).toBeHidden();

  await page.goto(marketScreenPath(marketId, 'assignments'));
  await expect(page.getByTestId('phase-rail-current')).toHaveText(/Assignment/, {
    timeout: 15000,
  });
  await page.getByTestId('phase-rail-menu-button').click();
  await page.getByTestId('phase-transition-applications').click();
  await page.getByTestId('back-to-review-confirm-submit-button').click();
  await expect(page).toHaveURL(/\/applications$/, { timeout: 10000 });

  const importPage = new CsvImportPage(page);
  await importPage.open({ id: marketId });
  await importPage.chooseFile(FILE);
  await importPage.mapColumns(HEADERS, MAPPING);
  await expect(importPage.allMapped).toBeVisible();
  await importPage.clickPreview();
  await expect(importPage.previewMerge).toContainText(
    'The 1 updated application already decided keeps its verdict.',
  );
  await expect(importPage.returningNote).toBeHidden();
  await importPage.clickConfirm();
  await expect(importPage.resultSummary).toBeVisible();

  const all = new ApplicationsAllPage(page);
  await page.goto(marketScreenPath(marketId, 'applications'));
  await expect(all.statusOf(VENDOR)).toHaveText('Approved', { timeout: 15000 });

  await page.getByTestId('phase-transition-assignment').click();
  await expect(page).toHaveURL(/\/assignments$/, { timeout: 15000 });
  await page.goto(marketScreenPath(marketId, 'settings'));
  await page.getByTestId('market-setup-assign-button').click();
  await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/assignments$`), {
    timeout: 15000,
  });
  const seat = page.locator('[data-testid="tables-table-row"]').filter({ hasText: VENDOR });
  await expect(seat).toHaveCount(1, { timeout: 15000 });
  await expect(seat.getByTestId('tables-seat-not-approved')).toHaveCount(0);
});
