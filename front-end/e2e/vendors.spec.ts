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
    // The drawer opens on the application; the seats are one click away (E35/F01/S01).
    await vendorsPage.openTab('assignments');

    await expect(vendorsPage.detailAssignmentItems.first()).toBeVisible({ timeout: 5000 });
    await expect(vendorsPage.detailAssignmentItems).toHaveCount(1);
  });

  /**
   * The vendors page filters as the tables page does (E28/F02/S02): the same bar, asked of where
   * each vendor is placed, under the same address keys - so a filter set on one page is still set
   * on the other.
   */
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

    // Both are placed at full tables on the market's one day.
    await vendorsPage.choiceFilter.selectOption('half');
    await expect(page).toHaveURL(/[?&]choice=half/);
    await expect(vendorsPage.vendorListItems).toHaveCount(0);
    await expect(page.getByText('No vendors match these filters.')).toBeVisible();
    await expect(vendorsPage.summary).toContainText('0 of 2 vendors shown');

    await vendorsPage.choiceFilter.selectOption('full');
    await expect(vendorsPage.vendorListItems).toHaveCount(2);

    // Unassigned only, on a day they are placed, is nobody.
    await page.goto(
      `${marketScreenPath(seed.marketId, 'vendors')}?show=unassigned&date=${SEED_MARKET_DATE}`,
    );
    await expect(vendorsPage.dateFilterChip).toBeVisible({ timeout: 10000 });
    await expect(vendorsPage.vendorListItems).toHaveCount(0);
    // Beside it only the date is offered: the rest describe a placement an unplaced vendor lacks.
    await expect(page.getByTestId('vendors-filter-section')).toHaveCount(0);
    await expect(page.getByTestId('vendors-filter-choice')).toHaveCount(0);

    // The table status is a fact about tables: the vendors page neither offers nor shows it.
    await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?status=empty`);
    await expect(vendorsPage.vendorListItems).toHaveCount(2, { timeout: 10000 });
    await expect(page.getByTestId('vendors-filter-chip-status')).toHaveCount(0);

    // A day set on the tables is still set on the vendors, and back again.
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
    // The finding: the payoff screen listed unassigned vendors by email under a heading and said
    // nothing else, beside a summary reporting nineteen free tables (E12).
    //
    // One table for two approved vendors, so exactly one of them cannot be placed. Planned that
    // way from the start: the plan is settled once the market leaves draft (E31/F01/S01).
    const seed = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { tables: 1 },
    );

    // "N unassigned" on the Assignments page leads to Vendors filtered to them (E22/F04/S04).
    await page.goto(marketScreenPath(seed.marketId, 'assignments'));
    await page.getByTestId('result-unassigned-link').click();
    const unplaced = page.getByTestId('vendors-list-item').first();
    await expect(unplaced).toBeVisible({ timeout: 15000 });
    await unplaced.click();

    // It leads to that vendor's panel, where the date card says why rather than showing an
    // em dash on a card the same colour as a placed one.
    await page.waitForURL(/\/markets\/[^/]+\/vendors\?.*vendor=/, { timeout: 10000 });
    // The drawer opens on their application, as everywhere; their seats are a tab away.
    await new VendorsPage(page).openTab('assignments');
    const card = page.getByTestId('vendors-detail-assignment-item').first();
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card).toHaveAttribute('data-state', 'unplaced');
    await expect(page.getByTestId('vendor-date-card-reason').first()).toContainText(/taken|free/);

    // And closes on Escape, per E09/F03/S03.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('vendors-detail-close')).toBeHidden({ timeout: 5000 });
  });

  test('a vendor is named, with their address beside it, and found by either', async ({
    authenticatedPage: page,
    request,
  }) => {
    // A market of 232 vendors was a list of 232 gmail addresses (E13/F02/S01). The address stays
    // on every row: two vendors can share a name, and the address is what check-in matches on.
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

    // The box read "Filter by email" and matched only that, so finding someone by name meant
    // already knowing their address.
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

  /**
   * The vendor drawer says `role="dialog" aria-modal="true"`, which tells a screen reader that
   * everything outside it is out of play, and the scrim stops the mouse from reaching it. Nothing
   * stopped the keyboard: fourteen controls behind the drawer stayed in the tab order, "Publish
   * Market" among them, so a keyboard user could tab onto it and press Enter (E14/F02/S02).
   *
   * QC finding F13 read this as an appearance problem - a rail that "keeps its full green and looks
   * live". It does not: the scrim dims everything behind it to 60%, measured, the rail no more
   * brightly than the Back button beside it. What actually presented itself as available was the
   * focus indicator.
   */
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
    // Published, so the rail's forward step is enabled and can take focus (ADR 0022).
    await publishResults(request, BACKEND_URL, TEST_USER.email, seed.marketId);
    const vendorsPage = new VendorsPage(page);
    await vendorsPage.goto(seed.marketId);
    await expect(vendorsPage.vendorListItems.first()).toBeVisible({ timeout: 10000 });

    // The rail's one forward action, named by the testid it carries rather than taken by position.
    // From `assignment` that is `market_days`, labelled "Publish market": `offers` is a valid edge
    // but sits off the spine, so it is not the forward step.
    const railForward = page.getByTestId('phase-transition-market_days');
    await expect(railForward).toBeVisible();
    await railForward.focus();
    await expect(railForward).toBeFocused();

    await vendorsPage.clickVendor(0);
    await expect(vendorsPage.detailCloseButton).toBeVisible({ timeout: 5000 });

    // Twenty tabs is more than the whole page holds, so if anything behind the drawer were still
    // reachable this would land on it.
    //
    // `inert` takes the rest of the page out of the tab order; it does not TRAP focus. So tabbing
    // off the drawer's last control leaves the document for the browser's own chrome, and
    // `document.activeElement` reports `<body>` until the next Tab re-enters at the drawer's first
    // control. That is expected, and `<body>` is not a control anyone can operate - so what this
    // asserts is that focus never lands on a control outside the drawer, and separately that it
    // does land inside it, which is what stops the whole loop passing on a page with no focus at
    // all.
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

    // AC3: the scrim still dismisses on click, which is the behaviour that was already right.
    await vendorsPage.detailOverlay.click({ position: { x: 20, y: 20 } });
    await expect(vendorsPage.detailCloseButton).toBeHidden({ timeout: 5000 });

    // And the page behind is handed back, not left inert.
    await railForward.focus();
    await expect(railForward).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
  });
});
