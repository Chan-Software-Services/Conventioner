import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import {
  publishResults,
  seedPublishedMarketWithAssignments,
  SEED_MARKET_DATE,
} from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { VendorsPage } from './pages/VendorsPage';

test.describe('Vendor browsing and search', () => {
  test('search filters vendors by email, detail panel shows per-date assignments', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    const vendorsPage = new VendorsPage(page);
    await vendorsPage.goto(seed.marketId);

    await expect(vendorsPage.vendorListItems.first()).toBeVisible({ timeout: 10000 });
    await expect(vendorsPage.vendorListItems).toHaveCount(2);

    await vendorsPage.search('alice');
    await expect(vendorsPage.vendorListItems).toHaveCount(1);

    await vendorsPage.search('nonexistent@example.com');
    await expect(vendorsPage.vendorListItems).toHaveCount(0);

    await vendorsPage.search('');
    await expect(vendorsPage.vendorListItems).toHaveCount(2);

    await vendorsPage.clickVendor(0);
    await expect(vendorsPage.detailCloseButton).toBeVisible({ timeout: 5000 });
    await vendorsPage.openTab('assignments');

    await expect(vendorsPage.detailAssignmentItems.first()).toBeVisible({ timeout: 5000 });
    await expect(vendorsPage.detailAssignmentItems).toHaveCount(1);
  });

  test('the vendors filter by where they are placed, and keep the filter across pages', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    const vendorsPage = new VendorsPage(page);
    await vendorsPage.goto(seed.marketId);
    await expect(vendorsPage.vendorListItems).toHaveCount(2, { timeout: 10000 });

    await vendorsPage.choiceFilter.selectOption('half');
    await expect(page).toHaveURL(/[?&]choice=half/);
    await expect(vendorsPage.vendorListItems).toHaveCount(0);
    await expect(page.getByText('No vendors match these filters.')).toBeVisible();
    await expect(vendorsPage.summary).toContainText('0 of 2 vendors shown');

    await vendorsPage.choiceFilter.selectOption('full');
    await expect(vendorsPage.vendorListItems).toHaveCount(2);

    await page.goto(
      `${marketScreenPath(seed.marketId, 'vendors')}?show=unassigned&date=${SEED_MARKET_DATE}`,
    );
    await expect(vendorsPage.dateFilterChip).toBeVisible({ timeout: 10000 });
    await expect(vendorsPage.vendorListItems).toHaveCount(0);
    await expect(page.getByTestId('vendors-filter-section')).toHaveCount(0);
    await expect(page.getByTestId('vendors-filter-choice')).toHaveCount(0);

    await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?status=empty`);
    await expect(vendorsPage.vendorListItems).toHaveCount(2, { timeout: 10000 });
    await expect(page.getByTestId('vendors-filter-chip-status')).toHaveCount(0);

    await page.goto(
      `${marketScreenPath(seed.marketId, 'assignments')}?date=${SEED_MARKET_DATE}&status=assigned`,
    );
    await expect(page.getByTestId('tables-filter-chip-date')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('market-pages-vendors').click();
    await expect(vendorsPage.dateFilterChip).toBeVisible({ timeout: 10000 });
    await expect(vendorsPage.dateFilter).toHaveValue(SEED_MARKET_DATE);
    await expect(page, 'the table status stays with the tables').not.toHaveURL(/status=/);
    await expect(vendorsPage.vendorListItems).toHaveCount(2);

    await page.getByTestId('market-pages-assignments').click();
    await expect(page.getByTestId('tables-filter-chip-date')).toBeVisible({ timeout: 10000 });

    await page.getByTestId('market-pages-vendors').click();
    await vendorsPage.clearAllFilterButton.click();
    await expect(page).not.toHaveURL(/date=/);
    await expect(vendorsPage.summary).toContainText('2 of 2 vendors assigned');
  });

  test('an unplaced vendor is opened from the payoff screen and told why', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { tables: 1 },
    );

    await page.goto(marketScreenPath(seed.marketId, 'assignments'));
    await page.getByTestId('result-unassigned-link').click();
    const unplaced = page.getByTestId('vendors-list-item').first();
    await expect(unplaced).toBeVisible({ timeout: 15000 });
    await unplaced.click();

    await page.waitForURL(/\/markets\/[^/]+\/vendors\?.*vendor=/, { timeout: 10000 });
    await new VendorsPage(page).openTab('assignments');
    const card = page.getByTestId('vendors-detail-assignment-item').first();
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card).toHaveAttribute('data-state', 'unplaced');
    await expect(page.getByTestId('vendor-date-card-reason').first()).toContainText(/taken|free/);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('vendors-detail-close')).toBeHidden({ timeout: 5000 });
  });

  test('a vendor is named, with their address beside it, and found by either', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    const vendorsPage = new VendorsPage(page);
    await vendorsPage.goto(seed.marketId);
    await expect(vendorsPage.vendorListItems.first()).toBeVisible({ timeout: 10000 });

    const alice = vendorsPage.vendorListItems.filter({ hasText: 'alice@example.com' });
    await expect(alice).toContainText('Alice Example');
    await expect(alice).toContainText('alice@example.com');

    await expect(page.getByTestId('vendors-search-input')).toHaveAttribute(
      'placeholder',
      /name or email/i,
    );
    await vendorsPage.search('Alice Example');
    await expect(vendorsPage.vendorListItems).toHaveCount(1);

    await vendorsPage.search('');
    await vendorsPage.clickVendor(0);
    await expect(page.getByTestId('vendors-detail-email')).toBeVisible({ timeout: 5000 });
  });

  test('while the vendor drawer is open, nothing behind it can be tabbed to', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await publishResults(request, BACKEND_URL, TEST_USER.email, seed.marketId);
    const vendorsPage = new VendorsPage(page);
    await vendorsPage.goto(seed.marketId);
    await expect(vendorsPage.vendorListItems.first()).toBeVisible({ timeout: 10000 });

    const railForward = page.getByTestId('phase-transition-market_days');
    await expect(railForward).toBeVisible();
    await railForward.focus();
    await expect(railForward).toBeFocused();

    await vendorsPage.clickVendor(0);
    await expect(vendorsPage.detailCloseButton).toBeVisible({ timeout: 5000 });

    await vendorsPage.detailCloseButton.focus();
    let landedInside = 0;
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press('Tab');
      const where = await page.evaluate(() => {
        const panel = document.querySelector('[data-testid="vendors-detail-panel"]');
        const active = document.activeElement;
        if (!panel || !active) return 'nothing focused';
        if (panel.contains(active)) return 'inside';
        if (active === document.body) return 'left the document';
        return `outside: ${(active.textContent || active.tagName).trim().slice(0, 40)}`;
      });
      expect(where, `tab ${i + 1} reached a control behind the drawer`).not.toMatch(/^outside: /);
      if (where === 'inside') landedInside += 1;
    }
    expect(landedInside, 'no tab ever landed in the drawer').toBeGreaterThan(0);

    await vendorsPage.detailOverlay.click({ position: { x: 20, y: 20 } });
    await expect(vendorsPage.detailCloseButton).toBeHidden({ timeout: 5000 });

    await railForward.focus();
    await expect(railForward).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
  });
});
