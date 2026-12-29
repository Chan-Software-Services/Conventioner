import type { Page, Request } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, MarketSetupPage } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { planSetupObject, seedApplicantMarket } from './helpers/seedApplicantMarket';
import { marketSetupPath } from './helpers/marketScreens';
import { upcomingSaturday } from './helpers/upcoming';

const PLAN_WRITE = /\/markets\/[^/]+\/plan$/;

function isPlanWrite(req: Request): boolean {
  return req.method() === 'PUT' && PLAN_WRITE.test(req.url());
}

function watchPlanWrites(page: Page): { mostAtOnce: () => number } {
  let out = 0;
  let most = 0;
  const done = (req: Request) => {
    if (isPlanWrite(req)) out -= 1;
  };
  page.on('request', (req) => {
    if (!isPlanWrite(req)) return;
    out += 1;
    most = Math.max(most, out);
  });
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return { mostAtOnce: () => most };
}

async function storedDates(
  request: Parameters<typeof seedDraftMarket>[0],
  marketId: string,
): Promise<string[]> {
  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { market } = (await res.json()) as {
    market: { setupObject?: { marketDates?: { date: string }[] } };
  };
  return (market.setupObject?.marketDates ?? []).map((d) => d.date);
}

test.describe('The plan saves one at a time', () => {
  test('a slow first save never stores an older plan over the last edit', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const first = upcomingSaturday(0);
    const second = upcomingSaturday(1);

    let held = false;
    let releaseAnswered: () => void = () => {};
    const heldAnswered = new Promise<void>((resolve) => (releaseAnswered = resolve));
    await page.route(PLAN_WRITE, async (route) => {
      if (route.request().method() !== 'PUT' || held) return route.continue();
      held = true;
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      await route.continue();
    });
    page.on('requestfinished', (req) => {
      if (isPlanWrite(req) && JSON.stringify(req.postDataJSON()).includes(first)) {
        if (!JSON.stringify(req.postDataJSON()).includes(second)) releaseAnswered();
      }
    });
    const writes = watchPlanWrites(page);

    await page.goto(marketSetupPath(marketId));
    const setup = new MarketSetupPage(page);
    const firstSent = page.waitForRequest(isPlanWrite);
    await setup.addMarketDate(first);
    await firstSent;
    await setup.addMarketDate(second);

    await heldAnswered;
    await expect(page.getByTestId('market-setup-plan-saved')).toBeVisible();
    expect(await storedDates(request, marketId)).toEqual([first, second]);
    await expect(page.getByTestId(`setup-dates-day-${second}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(writes.mostAtOnce()).toBe(1);
  });

  test('a refused save puts the plan back as the server holds it, and says why', async ({
    authenticatedPage: page,
    request,
  }) => {
    const held = upcomingSaturday(0);
    const refused = upcomingSaturday(1);
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { draft: true, setupObject: planSetupObject([held]) },
    );

    await page.goto(marketSetupPath(marketId));
    const setup = new MarketSetupPage(page);
    await expect(page.getByTestId(`setup-dates-day-${held}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const opened = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'applications' },
    });
    expect(opened.ok()).toBe(true);

    const refusal = page.waitForResponse((res) => isPlanWrite(res.request()));
    await setup.addMarketDate(refused);
    expect((await refusal).status()).toBe(400);

    const line = page.getByTestId('market-setup-plan-refused');
    await expect(line).toContainText('The setup is settled');
    await expect(line).toContainText('The plan is back as it was last saved.');
    await expect(page.getByTestId('market-setup-plan-retry-button')).toHaveCount(0);
    await expect(page.getByTestId(`setup-dates-day-${refused}`)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(await storedDates(request, marketId)).toEqual([held]);

    const reread = page.waitForResponse(
      (res) => res.request().method() === 'GET' && res.url().endsWith(`/markets/${marketId}`),
    );
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await reread;
    await expect(page.getByTestId('phase-rail-current')).toHaveText(/Applications/);
    await expect(page.getByTestId(`setup-dates-day-${refused}`)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  test('a failed save offers Retry, and a move over it stops and says why', async ({
    authenticatedPage: page,
    request,
  }) => {
    const held = upcomingSaturday(0);
    const added = upcomingSaturday(1);
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { draft: true, setupObject: planSetupObject([held]) },
    );
    const moves: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith(`/markets/${marketId}/transition`)) {
        moves.push(req.url());
      }
    });

    await page.goto(marketSetupPath(marketId));
    const setup = new MarketSetupPage(page);
    await page.route(PLAN_WRITE, (route) =>
      route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue(),
    );
    await setup.addMarketDate(added);

    await expect(page.getByTestId('market-setup-plan-save-error')).toHaveText(
      'You seem to be offline. Check the connection and try again.',
    );
    await expect(page.getByTestId('market-setup-plan-retry-button')).toBeVisible();
    await expect(page.getByTestId(`setup-dates-day-${added}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await setup.clickTransition('applications');
    await page.getByTestId('open-applications-submit-button').click();
    await expect(page.getByTestId('phase-rail-error')).toHaveText(
      'The market did not move, because the plan did not save. ' +
        'You seem to be offline. Check the connection and try again.',
    );
    await expect(page.getByTestId('phase-rail-current')).toHaveText(/Draft/);
    expect(moves).toEqual([]);

    await page.unroute(PLAN_WRITE);
    await page.getByTestId('market-setup-plan-retry-button').click();
    await expect(page.getByTestId('market-setup-plan-saved')).toBeVisible();
    expect(await storedDates(request, marketId)).toEqual([held, added]);
  });
});

test.describe('The plan on the way out of the page', () => {
  test.use({
    userAgent: async ({ browser }, use) => {
      const cdp = await browser.newBrowserCDPSession();
      const { userAgent } = await cdp.send('Browser.getVersion');
      await cdp.detach();
      await use(userAgent);
    },
  });

  test('a reload inside the pause is asked by the browser, and sends the edit on the way out', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const added = upcomingSaturday(0);

    await page.goto(marketSetupPath(marketId));
    const setup = new MarketSetupPage(page);
    await expect(page.getByTestId('setup-dates-month')).toBeVisible();

    const asked: string[] = [];
    page.on('dialog', (dialog) => {
      asked.push(dialog.type());
      void dialog.accept();
    });
    const writes = watchPlanWrites(page);

    await setup.addMarketDate(added);
    expect(writes.mostAtOnce()).toBe(0);
    await page.reload();
    await expect(page.getByTestId('setup-dates-month')).toBeVisible();

    expect(asked).toEqual(['beforeunload']);
    await expect.poll(() => storedDates(request, marketId)).toEqual([added]);

    await page.reload();
    await expect(page.getByTestId(`setup-dates-day-${added}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(asked).toEqual(['beforeunload']);
  });
});
