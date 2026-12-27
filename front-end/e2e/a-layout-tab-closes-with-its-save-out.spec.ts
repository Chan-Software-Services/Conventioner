import type { APIRequestContext, Page, Route } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import { decideReviewSetup } from './helpers/decideReviewSetup';
import { saveApplicationForm } from './helpers/saveApplicationForm';
import { MINIMAL_APPLICATION_FORM, seedLayout, storedLayoutTables } from './helpers/seeds';

const SAVE = '**/floorplans/save-to-market';

const storedTables = (request: APIRequestContext, marketId: string) =>
  storedLayoutTables(request, BACKEND_URL, marketId);

async function holdTheNextSave(page: Page) {
  let taken: (route: Route) => void;
  const held = new Promise<Route>((resolve) => (taken = resolve));
  await page.route(SAVE, (route) => taken(route), { times: 1 });
  return {
    sent: () => held,
    async reachesTheServerUnanswered() {
      return (await (await held).fetch()).status();
    },
  };
}

test.describe('A layout tab that closes with its save out', () => {
  test.use({
    userAgent: async ({ browser }, use) => {
      const cdp = await browser.newBrowserCDPSession();
      const { userAgent } = await cdp.send('Browser.getVersion');
      await cdp.detach();
      await use(userAgent);
    },
  });

  test("leaves another tab's save standing when that one landed first", async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: [{ section: 'sec-gold', at: [6000, 6000] }],
    });
    const other = new LayoutPage(page);
    await other.goto(market.marketId, market.upper.id);
    const closing = new LayoutPage(await page.context().newPage());
    await closing.goto(market.marketId, market.upper.id);
    await expect(closing.tables).toHaveCount(1);

    const save = await holdTheNextSave(closing.page);
    await closing.toolAdd.click();
    await closing.clickAt([20_000, 6000]);
    await save.sent();
    await other.page.bringToFront();
    await other.saved(() => other.drag([6000, 6000], [6000, 15_000]));
    const theirs = await storedTables(request, market.marketId);
    expect(theirs[0].yMm).toBeGreaterThan(14_000);

    await closing.page.bringToFront();
    await closing.clickAt([20_000, 12_000]);
    await expect(closing.tables).toHaveCount(3);
    expect(await save.reachesTheServerUnanswered()).toBe(409);
    await closing.page.close();

    await page.waitForTimeout(1500);
    expect(await storedTables(request, market.marketId)).toEqual(theirs);
  });

  test('keeps its last table when its own save landed first', async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: [{ section: 'sec-gold', at: [6000, 6000] }],
    });
    const closing = new LayoutPage(await page.context().newPage());
    await closing.goto(market.marketId, market.upper.id);
    await expect(closing.tables).toHaveCount(1);

    const save = await holdTheNextSave(closing.page);
    await closing.toolAdd.click();
    await closing.clickAt([20_000, 6000]);
    await save.sent();
    await closing.clickAt([20_000, 12_000]);
    await expect(closing.tables).toHaveCount(3);
    expect(await save.reachesTheServerUnanswered()).toBe(200);
    await closing.page.close();

    await expect.poll(() => storedTables(request, market.marketId)).toHaveLength(3);
  });

  test('keeps its last move when its save was refused for the setup being settled', async ({
    authenticatedPage: page,
    request,
  }) => {
    const market = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: [{ section: 'sec-gold', at: [6000, 6000] }],
      intakeMode: 'form',
    });
    await saveApplicationForm(request, BACKEND_URL, market.marketId, MINIMAL_APPLICATION_FORM);
    await decideReviewSetup(request, BACKEND_URL, market.marketId);
    const closing = new LayoutPage(await page.context().newPage());
    await closing.goto(market.marketId, market.upper.id);
    await expect(closing.tables).toHaveCount(1);

    const save = await holdTheNextSave(closing.page);
    await closing.toolAdd.click();
    await closing.clickAt([20_000, 6000]);
    await save.sent();
    const moved = await request.post(`${BACKEND_URL}/markets/${market.marketId}/transition`, {
      data: { toPhase: 'applications' },
    });
    expect(moved.ok()).toBe(true);

    await closing.undo.click();
    await expect(closing.tables).toHaveCount(1);
    await closing.toolSelect.click();
    await closing.drag([6000, 6000], [6000, 15_000]);
    expect(await save.reachesTheServerUnanswered()).toBe(409);
    await closing.page.close();

    await expect
      .poll(async () => (await storedTables(request, market.marketId))[0].yMm)
      .toBeGreaterThan(14_000);
  });
});
