import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, MarketSetupPage } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import { seedLayout, storedLayoutTables } from './helpers/seeds';

const GOLD_1 = 'Gold row 1, Standard 6 ft';
const GOLD_2 = 'Gold row 2, Standard 6 ft';
const STALE = 'This layout changed elsewhere. Reload to see the latest.';

const storedTables = (request: APIRequestContext, marketId: string) =>
  storedLayoutTables(request, BACKEND_URL, marketId);

async function seeded(request: APIRequestContext) {
  return seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables: [{ section: 'sec-gold', at: [6000, 6000] }],
  });
}

test.describe('A layout saves once', () => {
  test('a tab holding an older layout is told so, keeps what it shows, and reloads to the latest', async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seeded(request);
    const first = new LayoutPage(page);
    await first.goto(market.marketId, market.upper.id);
    await expect(first.tables).toHaveCount(1);
    const second = new LayoutPage(await page.context().newPage());
    await second.goto(market.marketId, market.upper.id);
    await expect(second.tables).toHaveCount(1);

    await first.saved(() => first.drag([6000, 6000], [6000, 15_000]));
    const theirs = (await storedTables(request, market.marketId))[0];
    expect(theirs.yMm).toBeGreaterThan(14_000);

    await second.toolAdd.click();
    await second.clickAt([20_000, 6000]);
    await expect(second.saveState).toContainText(STALE);
    await expect(second.saveState, 'read out as it is said').toHaveRole('alert');
    await expect(second.saveReload).toBeVisible();
    await expect(second.saveRetry).toHaveCount(0);
    await expect(second.table(GOLD_2)).toBeVisible();
    await second.toolSelect.click();
    await expect(second.selectionPosition).toHaveText('20.0 m, 6.0 m');
    expect(await storedTables(request, market.marketId)).toEqual([theirs]);

    await second.saveReload.click();
    await expect(second.tables).toHaveCount(1);
    await expect(second.saveState).toHaveText('Saved');
    const at = await second.onScreen([theirs.xMm, theirs.yMm]);
    const top = (await second.tableTop(GOLD_1).boundingBox())!;
    expect(top.y + top.height / 2).toBeCloseTo(at.y, 0);

    await second.toolAdd.click();
    await second.saved(() => second.clickAt([20_000, 6000]));
    expect(await storedTables(request, market.marketId)).toHaveLength(2);
  });

  test("Market Setup's autosave from before a layout edit is refused, never erasing a table, and lands made again", async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seeded(request);
    await page.goto(`/markets/${encodeURIComponent(market.marketId)}/setup`);
    await expect(page.getByTestId('setup-section-count-0')).toHaveText('1');
    const lowerCount = page.getByTestId('setup-section-count-input-2');
    const countAsRead = await lowerCount.inputValue();

    const layout = new LayoutPage(await page.context().newPage());
    await layout.goto(market.marketId, market.upper.id);
    await layout.toolAdd.click();
    await layout.saved(async () => {
      await layout.clickAt([12_000, 9000]);
      await layout.clickAt([18_000, 9000]);
    });
    expect(await storedTables(request, market.marketId)).toHaveLength(3);

    const planPut = () =>
      page.waitForResponse(
        (response) =>
          response.url().includes(`/markets/${market.marketId}/plan`) &&
          response.request().method() === 'PUT',
      );
    const refused = planPut();
    await page.bringToFront();
    await lowerCount.fill('9');
    expect((await refused).status()).toBe(409);
    const setup = new MarketSetupPage(page);
    await expect(setup.planRefused).toContainText(
      'This market changed while you were working on it, so your change was not saved. ' +
        'Reload to see the latest, then make your change again.',
    );
    await expect(lowerCount).toHaveValue(countAsRead);
    expect(await storedTables(request, market.marketId)).toHaveLength(3);

    const saved = planPut();
    await lowerCount.fill('9');
    expect((await saved).ok()).toBe(true);

    const tables = await storedTables(request, market.marketId);
    expect(tables.map((table) => table.number)).toEqual([1, 2, 3]);
    const read = await request.get(`${BACKEND_URL}/markets/${market.marketId}`);
    const { market: stored } = (await read.json()) as {
      market: { setupObject: { sections: { name: string; count: number }[] } };
    };
    expect(stored.setupObject.sections.map((section) => [section.name, section.count])).toEqual([
      ['Gold row', 3],
      ['Silver aisle', 0],
      ['Bronze corner', 9],
    ]);
    await layout.page.bringToFront();
    await layout.toolSelect.click();
    await layout.saved(() => layout.drag([12_000, 9000], [12_000, 14_000]));
    expect(await storedTables(request, market.marketId)).toHaveLength(3);
  });
});

test.describe('A layout whose save did not land', () => {
  test('keeps what is on screen with Retry, and asks before a move in the app drops it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seeded(request);
    const layout = new LayoutPage(page);
    await layout.goto(market.marketId, market.upper.id);
    await expect(layout.tables).toHaveCount(1);

    await page.route('**/floorplans/save-to-market', (route) => route.abort());
    await layout.toolAdd.click();
    await layout.clickAt([15_000, 12_000]);
    await expect(layout.saveState).toContainText(
      'You seem to be offline. Check the connection and try again.',
    );
    await expect(layout.saveRetry).toBeVisible();
    await expect(layout.table(GOLD_2)).toBeVisible();

    await layout.location('Lower Hall').click();
    await expect(page.getByTestId('unsaved-work-sentence')).toHaveText(
      "This layout's last changes are not saved. Leaving drops them.",
    );
    await page.getByTestId('unsaved-work-cancel-button').click();
    await expect(layout.location('Upper Hall')).toHaveAttribute('aria-current', 'page');
    await expect(layout.table(GOLD_2)).toBeVisible();
    expect(await storedTables(request, market.marketId)).toHaveLength(1);

    await page.unroute('**/floorplans/save-to-market');
    await layout.saved(() => layout.saveRetry.click());
    expect(await storedTables(request, market.marketId)).toHaveLength(2);
    await layout.location('Lower Hall').click();
    await expect(layout.location('Lower Hall')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('unsaved-work-window')).toHaveCount(0);
  });
});

test.describe('A layout on the way out of the page', () => {
  test.use({
    userAgent: async ({ browser }, use) => {
      const cdp = await browser.newBrowserCDPSession();
      const { userAgent } = await cdp.send('Browser.getVersion');
      await cdp.detach();
      await use(userAgent);
    },
  });

  test('a reload inside the wait is asked by the browser, and keeps the last table placed', async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seeded(request);
    const layout = new LayoutPage(page);
    await layout.goto(market.marketId, market.upper.id);
    await expect(layout.tables).toHaveCount(1);

    const asked: string[] = [];
    page.on('dialog', (dialog) => {
      asked.push(dialog.type());
      void dialog.accept();
    });

    await layout.toolAdd.click();
    await layout.clickAt([15_000, 12_000]);
    await expect(layout.table(GOLD_2)).toBeVisible();
    await page.reload();

    expect(asked).toEqual(['beforeunload']);
    await expect.poll(async () => (await storedTables(request, market.marketId)).length).toBe(2);
    await page.reload();
    await expect(layout.tables).toHaveCount(2);
    await expect(layout.table(GOLD_2)).toBeVisible();
    expect(asked).toEqual(['beforeunload']);
  });
});
