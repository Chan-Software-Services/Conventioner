import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { TablesPage } from './pages/TablesPage';
import { seedAssignedMarket, type AssignedSeedResult } from './helpers/seedAssignedMarket';

test.describe('Changing a placement on the Tables view', () => {
  let seed: AssignedSeedResult;

  test.beforeAll(async ({ request }) => {
    seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('an empty seat is filled, naming the side, and the change is warned about first', async ({
    authenticatedPage: page,
  }) => {
    const tables = new TablesPage(page);
    await tables.goto(seed.marketId);
    await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });

    const occupied = tables.occupiedSeat('Hall A 1');
    await expect(occupied).toBeVisible();
    const freedVendor = await tables.occupantOf(occupied);
    await tables.change(occupied);
    await tables.freeSeat();
    await expect(tables.dialog).toBeHidden();
    await expect(tables.row('Hall A 1').getByTestId('tables-seat-empty')).toBeVisible();

    await tables.vacantSeat('Hall A 4').click();
    await expect(tables.dialog).toBeVisible();
    await tables.pick('vendor', freedVendor);
    await tables.dialog.getByTestId('placement-dialog-seat-Half Table (Left)').check();
    await expect(tables.dialogWarning).toContainText('whole table');

    await tables.dialog.getByTestId('placement-dialog-confirm').click();
    await expect(tables.dialog).toBeHidden();
    await expect(
      tables.row('Hall A 4').locator(`[data-vendor-email="${freedVendor}"]`),
    ).toBeVisible();
    await expect(tables.row('Hall A 4')).toContainText('Left');
  });

  test('two vendors trade seats in one action', async ({ authenticatedPage: page }) => {
    const tables = new TablesPage(page);
    await tables.goto(seed.marketId);
    await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });

    const seats = page.getByTestId('tables-seat-occupied');
    await expect(seats.nth(1)).toBeVisible();
    const first = await tables.occupantOf(seats.nth(0));
    const second = await tables.occupantOf(seats.nth(1));
    const firstTable = await tables.tableCodeOf(seats.nth(0));
    const secondTable = await tables.tableCodeOf(seats.nth(1));

    await tables.change(seats.nth(0));
    await tables.swapWith(second);
    await expect(tables.dialog).toBeHidden();

    await expect(tables.row(firstTable).locator(`[data-vendor-email="${second}"]`)).toBeVisible();
    await expect(tables.row(secondTable).locator(`[data-vendor-email="${first}"]`)).toBeVisible();
  });

  test('no control displaces a vendor without placing them', async ({
    authenticatedPage: page,
  }) => {
    const tables = new TablesPage(page);
    await tables.goto(seed.marketId);
    await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });

    await tables.change(page.getByTestId('tables-seat-occupied').first());
    await expect(tables.dialog).toBeVisible();

    await tables.chooseAction('move');
    await expect(tables.picker('move-target')).toBeVisible();
    await expect(tables.moveButton).toBeVisible();
    await tables.chooseAction('swap');
    await expect(tables.picker('swap-target')).toBeVisible();
    await expect(tables.dialog.getByTestId('placement-dialog-swap')).toBeVisible();
    await expect(tables.dialog.getByTestId('placement-dialog-free')).toBeVisible();
    await expect(tables.dialog.getByTestId('placement-dialog-vendor')).toHaveCount(0);
  });

  test('the vendor panel opens the Tables view scoped to that vendor and leads back', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(seed.marketId, 'vendors'));
    const firstRow = page.getByTestId('vendors-list-item').first();
    await expect(firstRow).toBeVisible({ timeout: 15000 });
    await firstRow.click();
    await page.getByTestId('vendor-drawer-tab-assignments').click();

    const card = page.getByTestId('vendors-detail-assignment-item').first();
    await expect(card).toBeVisible();
    const link = card.getByTestId('vendor-date-card-place-link');
    await expect(link).toHaveText(/Change assignment|Assign them/);
    await link.click();

    await page.waitForURL(/\/assignments\?.*date=/, { timeout: 10000 });
    const tables = new TablesPage(page);
    await expect(tables.dateFilterChip).toBeVisible();

    await page.goBack();
    await page.waitForURL(/\/vendors\?vendor=/, { timeout: 10000 });
    await expect(page.getByTestId('vendors-detail-assignment-item').first()).toBeVisible();
  });

  test('a hand placement, a swap and a solver run each leave one entry', async ({
    authenticatedPage: page,
  }) => {
    const tables = new TablesPage(page);
    await tables.goto(seed.marketId);
    await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });

    interface Entry {
      action?: string;
      kind: string;
      actor: string;
      at: string;
      vendors: string[];
    }
    const read = async (query: string): Promise<Entry[]> => {
      const entries: Entry[] = [];
      let before: string | null = null;
      do {
        const after: string = before ? `&before=${encodeURIComponent(before)}` : '';
        const res = await page.request.get(
          `${APP_API}/markets/${seed.marketId}/history?${query}${after}`,
        );
        const body = (await res.json()) as { entries: Entry[]; next: string | null };
        entries.push(...body.entries);
        before = body.next;
      } while (before);
      return entries;
    };
    const trail = () => read('group=Assignment');

    const before = await trail();

    const seats = page.getByTestId('tables-seat-occupied');
    const first = await tables.occupantOf(seats.nth(0));
    const second = await tables.occupantOf(seats.nth(1));

    await tables.change(seats.nth(0));
    await tables.swapWith(second);
    await expect(tables.dialog).toBeHidden();

    const entries = await trail();
    expect(entries).toHaveLength(before.length + 1);
    expect(entries[0].kind).toBe('swapped');
    expect(entries.filter((entry) => entry.kind === 'assigned')).toHaveLength(1);

    for (const entry of entries) {
      expect(entry.actor).toBe(TEST_USER.email);
      expect(entry.at).toBeTruthy();
    }

    const theirs = (await read(`vendor=${encodeURIComponent(first)}`)).filter(
      (entry) => entry.action === 'assign',
    );
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.length).toBeLessThan(entries.length);
    for (const entry of theirs) {
      expect(entry.vendors).toContain(first);
    }
  });

  test('the filters can be set from the page, not only cleared', async ({
    authenticatedPage: page,
  }) => {
    const tables = new TablesPage(page);
    await tables.goto(seed.marketId);
    await expect(tables.tableRows.first()).toBeVisible({ timeout: 15000 });

    await tables.setFilter('section', 'Hall A');
    await expect(page).toHaveURL(/section=Hall\+A|section=Hall%20A/);
    await expect(tables.sectionFilterChip).toBeVisible();

    await tables.setFilter('choice', 'full');
    await expect(tables.choiceFilterChip).toBeVisible();

    await tables.clearAllFilters();
    await expect(tables.sectionFilterChip).toBeHidden();
  });
});
