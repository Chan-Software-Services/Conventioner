import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, LoginPage } from './fixtures';
import { ensureTestOrgAuthenticated, loginViaApi } from './helpers/seeds';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { ManageMarketPage } from './pages/ManageMarketPage';

const RUN = Date.now();
const USER = { email: `e2e-holds-still-${RUN}@example.com`, password: 'HoldsStill123!' };
const MARKETS = 12;

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1440, height: 900 };

const pageScroll = (page: Page) =>
  page.evaluate(() => ({
    y: window.scrollY,
    max: document.documentElement.scrollHeight - window.innerHeight,
  }));

async function overTheScrim(page: Page, testid: string): Promise<{ x: number; y: number }> {
  const window = (await page.getByTestId(`${testid}-window`).boundingBox())!;
  expect(window.y, 'a band of scrim above the window').toBeGreaterThanOrEqual(16);
  const point = { x: window.x + window.width / 2, y: window.y / 2 };
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid') ?? null,
    point,
  );
  expect(hit, 'the point is on the scrim').toBe(`${testid}-background`);
  return point;
}

async function drag(page: Page, from: { x: number; y: number }, yDistance: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', { ...from, yDistance, speed: 2000 });
  await cdp.detach();
}

async function expectTheScrimMovesNothing(page: Page, testid: string, at: number): Promise<void> {
  const point = await overTheScrim(page, testid);
  await page.mouse.move(point.x, point.y);
  for (const [how, move] of [
    ['a wheel down', () => page.mouse.wheel(0, 400)],
    ['a wheel up', () => page.mouse.wheel(0, -400)],
    ['a drag down the page', () => drag(page, point, -300)],
    ['a drag up the page', () => drag(page, point, 300)],
  ] as const) {
    await move();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
    expect((await pageScroll(page)).y, `${how} over the ${testid} scrim`).toBe(at);
  }
}

async function expectTheBodyScrolls(body: Locator, page: Page, at: number): Promise<void> {
  expect(
    await body.evaluate((el) => el.scrollHeight - el.clientHeight),
    'the body has more than it shows',
  ).toBeGreaterThan(40);
  const box = (await body.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => body.evaluate((el) => el.scrollTop), 'the body scrolls')
    .toBeGreaterThan(0);
  expect((await pageScroll(page)).y, 'the page behind the body').toBe(at);
}

test.describe('The page behind a dialog holds still', () => {
  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(USER.email, USER.password);
    await loginViaApi(request, BACKEND_URL, USER.email, USER.password);
    const organizationId = await ensureTestOrgAuthenticated(request, BACKEND_URL);
    for (let n = 1; n <= MARKETS; n++) {
      await seedDraftMarket(request, BACKEND_URL, USER.email, USER.password, {
        name: `Holds Still ${n} ${RUN}`,
        organizationId,
      });
    }
  });

  for (const [width, viewport] of [
    ['on a phone', PHONE],
    ['at a desk', DESK],
  ] as const) {
    test.describe(width, () => {
      test.use({ viewport });

      test('Manage market, and Permissions over it, hold the page where it was', async ({
        page,
      }) => {
        const login = new LoginPage(page);
        await login.login(USER.email, USER.password);
        await login.waitForMarkets();
        const manageButtons = page.getByTestId('market-card-manage-button');
        await expect(manageButtons).toHaveCount(MARKETS);

        const { max } = await pageScroll(page);
        expect(max, 'the page is taller than the window').toBeGreaterThan(200);
        const start = Math.round(max / 2);
        await page.evaluate((y) => window.scrollTo(0, y), start);
        await expect.poll(async () => (await pageScroll(page)).y).toBe(start);
        const inView = await manageButtons.evaluateAll((buttons) =>
          buttons.findIndex((button) => {
            const box = button.getBoundingClientRect();
            return box.top >= 0 && box.bottom <= window.innerHeight;
          }),
        );
        expect(inView, 'a Manage in view').toBeGreaterThanOrEqual(0);
        const cardManage = manageButtons.nth(inView);
        const cardManageAt = await cardManage.boundingBox();
        await cardManage.click();
        const manage = new ManageMarketPage(page);
        await manage.waitForOverlay();
        await expect(manage.peopleRows.first()).toBeVisible();
        expect((await pageScroll(page)).y, 'opening scrolled nothing').toBe(start);
        expect(await cardManage.boundingBox(), 'the Manage behind, where it was').toEqual(
          cardManageAt,
        );

        await expectTheScrimMovesNothing(page, 'manage-market', start);
        await expectTheBodyScrolls(page.getByTestId('manage-market-body'), page, start);

        await manage.showPermissions();
        await expectTheScrimMovesNothing(page, 'manage-market-permissions', start);
        await expectTheBodyScrolls(page.getByTestId('manage-market-permissions-body'), page, start);

        await page.keyboard.press('Escape');
        await expect(manage.permissionsWindow).toHaveCount(0);
        await expectTheScrimMovesNothing(page, 'manage-market', start);

        await page.keyboard.press('Escape');
        await expect(page.getByTestId('manage-market-window')).toHaveCount(0);
        expect((await pageScroll(page)).y, 'the page where it was').toBe(start);
        expect(await cardManage.boundingBox(), 'the Manage, where it was').toEqual(cardManageAt);
        await page.mouse.wheel(0, 400);
        await expect
          .poll(async () => (await pageScroll(page)).y, 'the page scrolls again')
          .toBeGreaterThan(start);
      });
    });
  }
});
