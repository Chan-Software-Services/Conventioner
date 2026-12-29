import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';

const FAILED = 'Something went wrong on our side. Try again in a moment.';

async function failThePlacementReads(page: Page): Promise<void> {
  await page.route(/\/markets\/[^/]+\/(assignment-statistics|tables)$/, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Internal server error' }),
    }),
  );
}

test('a vendor drawer shows their answers and why the placements are missing', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  await failThePlacementReads(page);

  await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?vendor=bob%40example.com`);
  const panel = page.getByTestId('vendor-drawer-panel-application');
  await expect(panel).toBeVisible({ timeout: 15000 });

  await expect(page.getByRole('heading', { name: 'Bob Example' })).toBeVisible();
  await expect(page.getByTestId('vendors-detail-answer-business_name')).toBeVisible();
  await expect(panel).not.toContainText('asks no questions');
  await expect(page.getByTestId('vendors-detail-load-error')).toContainText(FAILED);

  await page.keyboard.press('Escape');
  const rows = page.getByTestId('vendors-list-item');
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('vendors-summary')).toHaveText('2 vendors');
  await expect(page.getByTestId('vendor-date-count')).toHaveCount(0);
  await expect(page.getByTestId('vendors-filter-unassigned')).toHaveCount(0);
  await page.getByTestId('vendors-search-input').fill('Bob');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Bob Example');

  await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?show=unassigned&section=Hall%20A`);
  await expect(rows).toHaveCount(2, { timeout: 15000 });
  await expect(page.getByTestId('vendors-summary')).toHaveText('2 vendors');
  await page.getByTestId('vendors-export-button').click();
  await expect(page.getByTestId('vendor-export-filters-summary')).toHaveText('All vendors');
  await expect(page.getByTestId('vendor-export-summary')).toContainText('2 vendors');
});

test('a market before any assignment, its placements unread, still says "N vendors"', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    run: false,
  });
  await failThePlacementReads(page);

  await page.goto(marketScreenPath(seed.marketId, 'vendors'));
  const rows = page.getByTestId('vendors-list-item');
  await expect(rows).toHaveCount(2, { timeout: 15000 });
  await expect(page.getByTestId('vendors-summary')).toHaveText('2 vendors');
});
