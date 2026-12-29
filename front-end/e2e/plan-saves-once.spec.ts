import type { Page, Request, Response } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { marketSetupPath } from './helpers/marketScreens';

function countPlanSaves(page: Page): { count: () => number } {
  let saves = 0;
  page.on('request', (req: Request) => {
    if (req.method() === 'PUT' && /\/markets\/[^/]+\/plan$/.test(req.url())) saves += 1;
  });
  return { count: () => saves };
}

const QUIET_PAST_EIGHT_SAVE_PAUSES_MS = 5_000;

function theReRead(page: Page, marketId: string): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/markets/${marketId}`),
  );
}

async function runTheQuiet(page: Page, reRead: Promise<Response>): Promise<void> {
  await (await reRead).finished();
  await page.clock.pauseAt(Date.now() + 1_000);
  await page.clock.runFor(QUIET_PAST_EIGHT_SAVE_PAUSES_MS);
}

async function expectNoSaveInTheQuiet(page: Page): Promise<void> {
  await expect(page.getByTestId(/^market-setup-plan-sav(ing|ed)$/)).toHaveCount(0);
}

test.describe('The plan saves once per edit', () => {
  test('on Market Setup, one edit sends one save', async ({ authenticatedPage: page, request }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.clock.install();
    await page.goto(marketSetupPath(marketId));
    await page.getByTestId('setup-location-add-button').click();
    const saves = countPlanSaves(page);
    const reRead = theReRead(page, marketId);

    await page.getByTestId('setup-location-name-input-0').fill('Pier Hall');
    await expect.poll(saves.count).toBe(1);

    const saved = await page.getByTestId('market-setup-plan-saved').boundingBox();
    const plan = await page.getByTestId('plan-card-form').boundingBox();
    const card = await page.getByTestId('market-frame-card').boundingBox();
    expect(Math.abs(saved!.x + saved!.width - (plan!.x + plan!.width))).toBeLessThanOrEqual(1);
    expect(card!.y + card!.height - (saved!.y + saved!.height)).toBeGreaterThanOrEqual(16);

    await runTheQuiet(page, reRead);
    await expectNoSaveInTheQuiet(page);
    expect(saves.count()).toBe(1);
  });

  test('on the Settings page, one option edit sends one save', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.clock.install();
    await page.goto(marketSetupPath(marketId, 'settings'));
    const proportion = page.getByTestId('setup-options-max-proportion-input');
    await expect(proportion).toBeVisible();
    const saves = countPlanSaves(page);
    const reRead = theReRead(page, marketId);

    await proportion.fill('40');
    await expect.poll(saves.count).toBe(1);
    await runTheQuiet(page, reRead);
    await page.getByTestId('market-bar-tab-setup').click();
    await expect(page.getByTestId('setup-location-add-button')).toBeVisible();
    await expectNoSaveInTheQuiet(page);
    expect(saves.count()).toBe(1);
  });

  test("a second editor's change survives while the first tab stays open", async ({
    authenticatedPage: first,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await first.clock.install();
    await first.goto(marketSetupPath(marketId));
    await first.getByTestId('setup-location-add-button').click();
    const reRead = theReRead(first, marketId);
    await first.getByTestId('setup-location-name-input-0').fill('Pier Hall');
    await expect(first.getByTestId('market-setup-plan-saved')).toBeVisible();

    const second = await first.context().newPage();
    await second.goto(marketSetupPath(marketId));
    await expect(second.getByTestId('setup-location-name-input-0')).toHaveValue('Pier Hall');
    await second.getByTestId('setup-location-add-button').click();
    await second.getByTestId('setup-location-name-input-1').fill('Annex');
    await expect(second.getByTestId('market-setup-plan-saved')).toBeVisible();
    await second.close();

    await runTheQuiet(first, reRead);
    await expectNoSaveInTheQuiet(first);
    const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
    const { market } = (await res.json()) as {
      market: { setupObject: { locations: { name: string }[] } };
    };
    expect(market.setupObject.locations.map((l) => l.name)).toEqual(['Pier Hall', 'Annex']);
  });
});
