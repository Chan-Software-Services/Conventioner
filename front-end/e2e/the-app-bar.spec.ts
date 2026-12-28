import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, NO_ORG_USER, TEST_USER } from './fixtures';
import { LoginPage } from './pages/LoginPage';
import { MarketsPage } from './pages/MarketsPage';
import { grantMarketRole } from './helpers/grantMarketRole';
import { marketPagePath, marketScreenPath, vendorPagePath } from './helpers/marketScreens';
import { plantSignInCode } from './helpers/accountSecrets';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { ensureTestOrg, marketNameToSlug, seedMarketWithVendors } from './helpers/seeds';
import { settle } from './helpers/settle';
import { mainLinks, placeLink } from './helpers/topBar';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { signInOnThePage } from './helpers/vendorSignIn';
import { withUser } from './helpers/withUser';
import { MarketPage } from './pages/MarketPage';
import { VendorPage } from './pages/VendorPage';

/**
 * The app bar (T209): the way between an organizer's places, and in a market where its name stands.
 * Each test drives it as a person does, and asserts what they would see.
 */

const DESK = { width: 1280, height: 800 };

const bar = (page: Page) => page.getByTestId('app-bar');
const accountButton = (page: Page) => page.getByTestId('app-bar-account-button');
const accountMenu = (page: Page) => page.getByTestId('app-bar-account');
const signOutItem = (page: Page) => page.getByRole('menuitem', { name: 'Sign out', exact: true });
const connectedAppsItem = (page: Page) => page.getByRole('menuitem', { name: 'Connected apps' });
const changePasswordItem = (page: Page) => page.getByRole('menuitem', { name: 'Change password' });
const marketTitle = (page: Page) => page.getByTestId('market-bar-title');
const LONG_ADDRESS = {
  email: 'e2e-the-longest-address-of-any-organizer@example.com',
  password: 'e2epassword123',
};
const sixtyCharacterName = () =>
  `The Riverside Night Market of Makers ${Date.now()}`.padEnd(60, ' and Growers').slice(0, 60);
const everywhereItem = (page: Page) => page.getByRole('menuitem', { name: 'Sign out everywhere' });

test.describe('the bar on a desk', () => {
  let marketId: string;
  let marketName: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
    marketName = seeded.marketName;
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESK);
  });

  for (const height of [600, 800, 1080]) {
    test(`is 44px tall with the market frame directly under it at a window ${height} tall`, async ({
      authenticatedPage: page,
    }) => {
      await page.setViewportSize({ width: 1280, height });
      const paths = ['/markets', '/organizations', marketScreenPath(marketId, 'stats')];
      for (const path of paths) {
        await page.goto(path);
        await expect(placeLink(page, 'Markets')).toBeVisible();
        expect((await bar(page).boundingBox())?.height, path).toBe(44);
      }

      const frame = await page.getByTestId('market-frame').first().boundingBox();
      expect(frame?.y).toBe(44);
    });
  }

  test('marks the place it is in, and none off them', async ({ authenticatedPage: page }) => {
    const markets = placeLink(page, 'Markets');
    const organizations = placeLink(page, 'Organizations');

    for (const path of [
      '/markets',
      marketScreenPath(marketId, 'stats'),
      marketScreenPath(marketId, 'vendors'),
    ]) {
      await page.goto(path);
      await expect(markets, path).toHaveAttribute('aria-current', 'page');
      await expect(organizations, path).not.toHaveAttribute('aria-current');
      await expect(bar(page).locator('[aria-current="page"]'), path).toHaveCount(1);
    }

    await page.goto('/organizations');
    await expect(organizations).toHaveAttribute('aria-current', 'page');
    await expect(markets).not.toHaveAttribute('aria-current');

    await page.goto('/reset-password-request');
    await expect(markets).toBeVisible();
    await expect(markets).not.toHaveAttribute('aria-current');
    await expect(organizations).not.toHaveAttribute('aria-current');
  });

  test('draws the current link green and semibold, and moving between them moves neither', async ({
    authenticatedPage: page,
  }) => {
    const look = async (name: string) =>
      placeLink(page, name).evaluate((link) => {
        const style = getComputedStyle(link);
        const underline = getComputedStyle(link, '::after');
        const box = link.getBoundingClientRect();
        return {
          color: style.color,
          weight: style.fontWeight,
          underline: underline.height,
          left: box.left,
          width: box.width,
        };
      });
    const GREEN = 'rgb(54, 130, 111)';

    await page.goto('/markets');
    await expect(placeLink(page, 'Markets')).toHaveAttribute('aria-current', 'page');
    const markets = await look('Markets');
    const other = await look('Organizations');
    expect(markets).toMatchObject({ color: GREEN, weight: '600', underline: '2px' });
    expect(other.color).not.toBe(GREEN);
    expect(other.weight).toBe('400');

    await page.goto('/organizations');
    await expect(placeLink(page, 'Organizations')).toHaveAttribute('aria-current', 'page');
    const after = await look('Organizations');
    expect(after).toMatchObject({ color: GREEN, weight: '600', underline: '2px' });
    expect(after.left).toBe(other.left);
    expect(after.width).toBe(other.width);
  });

  test('its logo and links go where they say, in a landmark named Main', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    await placeLink(page, 'Organizations').click();
    await page.waitForURL(/\/organizations$/);

    await placeLink(page, 'Markets').click();
    await page.waitForURL(/\/markets$/);

    await page.goto('/organizations');
    await bar(page).getByRole('link', { name: 'Conventioner, Markets' }).click();
    await page.waitForURL(/\/markets$/);
  });

  test("a market's workspace has the market's name where the logo stood, with no arrow", async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    const logo = await page.getByTestId('app-bar-logo').boundingBox();
    await page.goto(marketScreenPath(marketId, 'stats'));
    const name = page.getByRole('heading', { level: 1 });
    await expect(name).toHaveText(marketName);
    await expect(name).toHaveAttribute('title', marketName);
    await expect(name).toHaveCSS('font-family', /^"?Merge One/);
    await expect(name).toHaveCSS('font-weight', '400');
    expect((await marketTitle(page).boundingBox())!.x).toBe(logo!.x);
    await expect(page.getByTestId('app-bar-logo')).toHaveCount(0);
    await expect(page.getByTestId('app-bar-back')).toBeHidden();

    await placeLink(page, 'Markets').click();
    await page.waitForURL(/\/markets$/);
    await expect(page.getByTestId('app-bar-logo')).toBeVisible();
    await expect(marketTitle(page)).toHaveCount(0);
  });

  test("the market's name is the one heading of its rank on the screens that name their job too", async ({
    authenticatedPage: page,
  }) => {
    for (const [screen, job] of [
      ['layout', 'Layout'],
      ['import', /import/i],
    ] as const) {
      await page.goto(marketScreenPath(marketId, screen));
      await expect(page.getByRole('heading', { level: 2, name: job }).first()).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText([marketName]);
    }
  });

  test("the market's name is the one heading of its rank while a draft starts from a Google Form", async ({
    authenticatedPage: page,
    request,
  }) => {
    const draft = await seedDraftMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'csv',
    });
    await page.goto(`/markets/${draft.marketId}/start-from-csv`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Draft this market from a Google Form' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText([draft.marketName]);
  });

  for (const width of [1280, 1000, 641]) {
    test(`at ${width}px a 60-character name gives way only after the account's address, and no link does`, async ({
      browser,
      request,
    }) => {
      ensureVerifiedUser(LONG_ADDRESS.email, LONG_ADDRESS.password);
      const seeded = await seedMarketWithVendors(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
        { name: sixtyCharacterName() },
      );
      await grantMarketRole(request, seeded.marketId, LONG_ADDRESS, 'viewer');
      await withUser(browser, LONG_ADDRESS.email, LONG_ADDRESS.password, async (page) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(marketScreenPath(seeded.marketId, 'stats'));
        await expect(marketTitle(page)).toHaveText(seeded.marketName);
        const address = accountButton(page).getByText(LONG_ADDRESS.email);
        const measure = async () => {
          const name = await marketTitle(page).evaluate((el) => el.scrollWidth - el.clientWidth);
          return { nameCut: name > 0, address: (await address.boundingBox())!.width };
        };

        const long = await measure();
        expect(long).toEqual(
          width === 1280
            ? { nameCut: false, address: expect.any(Number) }
            : { nameCut: true, address: 120 },
        );
        expect(long.address).toBeGreaterThanOrEqual(120);
        for (const place of ['Markets', 'Organizations']) {
          expect(
            await placeLink(page, place).evaluate((el) => el.scrollWidth - el.clientWidth),
            `${place} is whole`,
          ).toBe(0);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await expect(accountButton(page)).toBeInViewport({ ratio: 1 });

        await marketTitle(page).evaluate((el) => (el.textContent = 'Fair'));
        const short = await measure();
        expect(short.nameCut).toBe(false);
        expect(short.address).toBeGreaterThan(120);
      });
    });
  }

  test("a tab's focus ring is drawn whole inside it, the first and the last too", async ({
    authenticatedPage: page,
  }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(marketScreenPath(marketId, 'setup'));
      const tabs = page.getByTestId('market-bar').getByRole('link');
      for (const tab of [tabs.first(), tabs.last()]) {
        await tab.focus();
        await expect(tab).toHaveCSS(
          'box-shadow',
          'rgba(255, 255, 255, 0.35) 0px 0px 0px 3px inset',
        );
      }
    }
  });

  test('its account menu names the organizer, and walks and closes as a menu does', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    const button = accountButton(page);
    await expect(button).toContainText(TEST_USER.email);
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await button.focus();
    await page.keyboard.press('Enter');
    await expect(accountMenu(page)).toBeVisible();
    await expect(connectedAppsItem(page)).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(changePasswordItem(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(signOutItem(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(everywhereItem(page)).toBeFocused();

    // The arrows go round rather than leaving the menu.
    await page.keyboard.press('ArrowDown');
    await expect(connectedAppsItem(page)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(accountMenu(page)).toBeHidden();
    await expect(button).toBeFocused();

    await button.click();
    await expect(accountMenu(page)).toBeVisible();
    await page.getByRole('heading', { level: 1 }).click();
    await expect(accountMenu(page)).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('a press on another control closes the account menu and leaves focus on that control', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    await accountButton(page).click();
    await expect(accountMenu(page)).toBeVisible();

    // A control every Markets page draws: its search is drawn only past 12 markets (T223).
    const toggle = page.getByTestId('markets-phase-toggle-draft');
    await toggle.click();
    await expect(accountMenu(page)).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test('cuts a long address with an ellipsis, keeps it whole in a title, and keeps its shape', async ({
    authenticatedPage: page,
  }) => {
    const long = `an-organizer-with-a-very-long-address-indeed-${'x'.repeat(30)}@example.com`;
    await page.route(/\/check-session$/, (route) =>
      route.fulfill({ status: 200, json: { email: long } }),
    );
    await page.goto('/markets');
    await expect(accountButton(page)).toBeVisible();

    const address = accountButton(page).getByTitle(long);
    await expect(address).toHaveText(long);
    const cut = await address.evaluate((el) => ({
      cut: el.scrollWidth > el.clientWidth,
      overflow: getComputedStyle(el).textOverflow,
    }));
    expect(cut).toEqual({ cut: true, overflow: 'ellipsis' });

    const box = await accountButton(page).boundingBox();
    expect(box?.width).toBeLessThanOrEqual(260);
    expect(box?.height).toBe(32);
    const band = await bar(page).boundingBox();
    expect(band?.height).toBe(44);
    expect(box!.x + box!.width).toBe(band!.x + band!.width - 16);

    // At the narrowest desk layout the address gives way and nothing leaves the window.
    await page.setViewportSize({ width: 641, height: 800 });
    const narrow = await accountButton(page).boundingBox();
    expect(narrow!.x + narrow!.width).toBeLessThanOrEqual(641);
    const organizations = await placeLink(page, 'Organizations').boundingBox();
    expect(organizations!.x + organizations!.width).toBeLessThanOrEqual(narrow!.x);
  });

  test('signing out ends the session, forgets the organizer and the market, and lands on sign-in', async ({
    pageSignedInByTheForm: page,
  }) => {
    await page.goto(marketScreenPath(marketId, 'stats'));
    await expect(page.getByTestId('market-frame').first()).toBeVisible();
    // Remembered once the market has been read, which the frame does not wait for.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('lastMarketId')))
      .toBe(marketId);

    await accountButton(page).click();
    await signOutItem(page).click();

    await page.waitForURL(/\/login$/);
    expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('lastMarketId'))).toBeNull();
    await expect(mainLinks(page)).toHaveCount(0);

    // The server heard: the session is over.
    expect((await page.request.get('/api/check-session')).status()).toBe(401);
    await page.goto('/markets');
    await page.waitForURL(/\/login/);
  });

  for (const { failure, fail } of [
    { failure: 'answers 500', fail: 500 },
    { failure: 'gets no answer', fail: null },
  ]) {
    test(`signing out still signs this browser out when the server ${failure}`, async ({
      pageSignedInByTheForm: page,
    }) => {
      await page.route(/\/logout$/, (route) =>
        fail === null ? route.abort('internetdisconnected') : route.fulfill({ status: fail }),
      );
      await page.goto(marketScreenPath(marketId, 'stats'));
      await expect(page.getByTestId('market-frame').first()).toBeVisible();

      await accountButton(page).click();
      await signOutItem(page).click();

      await page.waitForURL(/\/login$/);
      expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
      expect(await page.evaluate(() => localStorage.getItem('lastMarketId'))).toBeNull();
      await expect(mainLinks(page)).toHaveCount(0);
    });
  }

  test('does not print', async ({ authenticatedPage: page }) => {
    await new MarketsPage(page).goto();
    await expect(bar(page)).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(bar(page)).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await expect(bar(page)).toBeVisible();
  });

  test("Page not found's words stand on the logo's left edge", async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/no/such/page');
    const heading = page.getByRole('heading', { name: 'Page not found' });
    await expect(heading).toBeVisible();

    const logo = await page.getByAltText('Conventioner, Markets').boundingBox();
    expect((await heading.boundingBox())?.x).toBe(logo!.x);
  });
});

test.describe('the bar on a phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });

  const GREEN = 'rgb(54, 130, 111)';
  const GUTTER = 16;
  let marketId: string;

  const menuButton = (page: Page) => page.getByTestId('app-bar-menu-button');
  const sheet = (page: Page) => page.getByTestId('app-bar-sheet');
  const scrim = (page: Page) => page.getByTestId('app-bar-scrim');
  const sheetLink = (page: Page, name: string) => sheet(page).getByRole('link', { name });
  const sheetSignOut = (page: Page) =>
    sheet(page).getByRole('button', { name: 'Sign out', exact: true });
  const sheetEverywhere = (page: Page) =>
    sheet(page).getByRole('button', { name: 'Sign out everywhere' });

  /** A box's edges against the window a person sees, whatever the page has scrolled to. */
  const inWindow = (locator: Locator) =>
    locator.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const seen = window.visualViewport!;
      return {
        left: box.left - seen.offsetLeft,
        right: box.right - seen.offsetLeft,
        windowWidth: seen.width,
      };
    });

  async function expectInsideTheWindow(locator: Locator, what: string): Promise<void> {
    const { left, right, windowWidth } = await inWindow(locator);
    expect(left, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
    expect(right, `${what} ends inside the window`).toBeLessThanOrEqual(windowWidth);
  }

  /** Drag the page sideways with a thumb, as nothing but a real gesture does on a phone. */
  async function thumbSideways(page: Page, distance: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: 300,
      y: 400,
      xDistance: -distance,
      yDistance: 0,
      speed: 2000,
    });
    await cdp.detach();
  }

  const sidewaysOverflow = (page: Page) =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  test('is one thin row, the logo and a menu button, with the places behind it', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    const logo = bar(page).getByRole('link', { name: 'Conventioner, Markets' });
    await expect(logo).toBeVisible();
    expect((await logo.boundingBox())?.height).toBe(44);
    await expect(mainLinks(page)).toBeHidden();
    await expect(accountButton(page)).toBeHidden();
    expect((await bar(page).boundingBox())?.height).toBe(44);

    const button = page.getByRole('button', { name: 'Open menu' });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    const box = await button.boundingBox();
    expect(box).toMatchObject({ width: 44, height: 44, y: 0 });
    await expectInsideTheWindow(button, 'the menu button');
  });

  test('in a market it is an arrow to Markets, the name and the menu button', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(marketId, 'attendance'));
    const arrow = page.getByRole('link', { name: 'Back to Markets' });
    await expect(marketTitle(page)).toBeVisible();
    await expect(page.getByTestId('app-bar-logo')).toHaveCount(0);
    expect(await arrow.boundingBox()).toEqual({ x: 0, y: 0, width: 44, height: 44 });
    expect(
      await arrow.locator('path').evaluate((line: SVGPathElement) => {
        const halfTheStroke = parseFloat(getComputedStyle(line).strokeWidth) / 2;
        return line.getBoundingClientRect().left - halfTheStroke * line.getScreenCTM()!.a;
      }),
      "the arrow's own line stands on the gutter",
    ).toBeCloseTo(GUTTER, 1);

    await arrow.tap();
    await page.waitForURL(/\/markets$/);
    await expect(page.getByTestId('app-bar-logo')).toBeVisible();
    await expect(arrow).toHaveCount(0);
  });

  test('a 60-character name pushes neither the arrow nor the menu button out, at 390 and 320', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { name: sixtyCharacterName() },
    );
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(marketScreenPath(seeded.marketId, 'attendance'));
      await expect(marketTitle(page)).toHaveAttribute('title', seeded.marketName);
      const parts = [page.getByTestId('app-bar-back'), marketTitle(page), menuButton(page)];
      let end = 0;
      for (const part of parts) {
        await expectInsideTheWindow(part, `a part of the bar at ${width}px`);
        const { left, right } = await inWindow(part);
        expect(left).toBeGreaterThanOrEqual(end);
        end = right;
      }
      expect((await menuButton(page).boundingBox())!.width).toBe(44);
      expect(await marketTitle(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      expect(await sidewaysOverflow(page)).toBe(0);
    }
  });

  test("a market screen's two bars end at 88px", async ({ authenticatedPage: page }) => {
    await page.goto(marketScreenPath(marketId, 'attendance'));
    const marketBar = page.getByTestId('market-bar');
    await expect(marketBar).toBeVisible();
    const box = await marketBar.boundingBox();
    expect(box).toMatchObject({ y: 44, height: 44 });
  });

  test('opens a sheet of 44px rows holding the two places, the address, Connected apps, Change password, Sign out and Sign out everywhere', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    await expect(sheet(page)).toHaveCount(0);

    await menuButton(page).tap();
    const close = page.getByRole('button', { name: 'Close menu' });
    await expect(close).toHaveAttribute('aria-expanded', 'true');
    const controls = await close.getAttribute('aria-controls');
    expect(await sheet(page).getAttribute('id')).toBe(controls);

    await expect(sheet(page).getByRole('navigation', { name: 'Main' })).toBeVisible();
    const rows = [
      sheetLink(page, 'Markets'),
      sheetLink(page, 'Organizations'),
      sheet(page).getByText(TEST_USER.email),
      sheetLink(page, 'Connected apps'),
      sheetLink(page, 'Change password'),
      sheetSignOut(page),
      sheetEverywhere(page),
    ];
    let above = 0;
    for (const row of rows) {
      const box = await row.boundingBox();
      expect(box!.height).toBe(44);
      expect(box!.y).toBeGreaterThanOrEqual(above);
      above = box!.y + box!.height;
      await expectInsideTheWindow(row, 'a row of the sheet');
    }
    expect(await sidewaysOverflow(page)).toBe(0);

    // It hangs from the bar, the window's whole width, over a scrim that starts under the bar.
    expect((await sheet(page).boundingBox())?.y).toBe(44);
    expect(await inWindow(sheet(page))).toEqual({ left: 0, right: 390, windowWidth: 390 });
    expect(await scrim(page).boundingBox()).toEqual({ x: 0, y: 44, width: 390, height: 800 });
  });

  test("Page not found's words stand on the logo's left edge", async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/no/such/page');
    const heading = page.getByRole('heading', { name: 'Page not found' });
    await expect(heading).toBeVisible();

    const logo = await page.getByAltText('Conventioner, Markets').boundingBox();
    expect((await heading.boundingBox())?.x).toBe(logo!.x);
  });

  test('marks the place it is in, green and semibold, its words on the gutter', async ({
    authenticatedPage: page,
  }) => {
    const look = (name: string) =>
      sheetLink(page, name).evaluate((row) => {
        const style = getComputedStyle(row);
        const mark = getComputedStyle(row, '::before');
        const words = document.createRange();
        words.selectNodeContents(row);
        return {
          color: style.color,
          weight: style.fontWeight,
          bar: mark.content === 'none' ? null : mark.width,
          words: words.getBoundingClientRect().left,
        };
      });

    await page.goto(marketScreenPath(marketId, 'attendance'));
    await menuButton(page).tap();
    await expect(sheetLink(page, 'Markets')).toHaveAttribute('aria-current', 'page');
    await expect(sheetLink(page, 'Organizations')).not.toHaveAttribute('aria-current');

    const current = await look('Markets');
    expect(current).toMatchObject({ color: GREEN, weight: '600', bar: null });
    const other = await look('Organizations');
    expect(other).toMatchObject({ weight: '400', bar: null });
    expect(other.color).not.toBe(GREEN);
    expect(current.words).toBe(GUTTER);
    expect(other.words).toBe(GUTTER);
  });

  test("holds the market's name and the arrow out of play behind its sheet", async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(marketId, 'attendance'));
    const behind = [page.getByTestId('app-bar-back'), marketTitle(page)];
    const inert = (part: Locator) => part.evaluate((el) => el.closest('[inert]') !== null);
    await expect(marketTitle(page)).toBeVisible();
    for (const part of behind) expect(await inert(part)).toBe(false);
    await menuButton(page).tap();
    await expect(sheet(page)).toBeVisible();
    for (const part of behind) expect(await inert(part)).toBe(true);
    expect(await inert(menuButton(page))).toBe(false);
  });

  test('moves focus in, holds the page behind out of play, and leaves the close button reachable', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    const sort = page.getByTestId('markets-sort-select');
    await expect(sort).toBeVisible();

    await menuButton(page).tap();
    await expect(sheetLink(page, 'Markets')).toBeFocused();

    expect(await sort.evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
    const logo = page.getByAltText('Conventioner, Markets');
    expect(await logo.evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
    for (const part of [sheet(page), scrim(page), menuButton(page)]) {
      expect(await part.evaluate((el) => el.closest('[inert]') !== null)).toBe(false);
    }

    // The tab order holds the sheet and the button, and nothing behind them.
    const seen = new Set<string>();
    for (let press = 0; press < 10; press++) {
      await page.keyboard.press('Tab');
      seen.add(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          if (el === document.body) return '';
          return el.getAttribute('aria-label') ?? el.textContent!.trim();
        }),
      );
    }
    seen.delete('');
    expect(
      [...seen].filter(
        (name) =>
          ![
            'Markets',
            'Organizations',
            'Approvals',
            'Connected apps',
            'Change password',
            'Sign out',
            'Sign out everywhere',
            'Close menu',
          ].includes(name),
      ),
    ).toEqual([]);
    expect(seen).toContain('Close menu');

    await page.getByRole('button', { name: 'Close menu' }).tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
    expect(await sort.evaluate((el) => el.closest('[inert]') !== null)).toBe(false);
  });

  test('Escape and a press on the scrim close it and return focus to the button', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');

    await menuButton(page).tap();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();

    await menuButton(page).tap();
    await expect(sheet(page)).toBeVisible();
    await scrim(page).tap({ position: { x: 195, y: 600 } });
    await expect(sheet(page)).toHaveCount(0);
    await expect(scrim(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
    await expect(page).toHaveURL(/\/markets$/);
  });

  test('choosing a row closes it, and so does any route change', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');

    await menuButton(page).tap();
    await sheetLink(page, 'Organizations').tap();
    await page.waitForURL(/\/organizations$/);
    await expect(sheet(page)).toHaveCount(0);

    // The place it is already in: nothing navigates, and the sheet closes all the same.
    await menuButton(page).tap();
    await sheetLink(page, 'Organizations').tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();

    // Nothing in the sheet moved the route.
    await menuButton(page).tap();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await page.waitForURL(/\/markets$/);
    await expect(sheet(page)).toHaveCount(0);
    expect(
      await page.getByTestId('markets-sort-select').evaluate((el) => el.closest('[inert]')),
    ).toBeNull();
  });

  test('its Sign out ends the session and lands on sign-in', async ({
    pageSignedInByTheForm: page,
  }) => {
    await page.goto(marketScreenPath(marketId, 'attendance'));
    await menuButton(page).tap();
    await sheetSignOut(page).tap();

    await page.waitForURL(/\/login$/);
    await expect(sheet(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
    expect((await page.request.get('/api/check-session')).status()).toBe(401);
  });

  test('a long address stays whole in the sheet, and nothing scrolls sideways', async ({
    authenticatedPage: page,
  }) => {
    const long = `an-organizer-with-a-very-long-address-indeed-${'x'.repeat(30)}@example.com`;
    await page.route(/\/check-session$/, (route) =>
      route.fulfill({ status: 200, json: { email: long } }),
    );
    await page.goto('/markets');
    await menuButton(page).tap();

    const address = sheet(page).getByText(long);
    await expect(address).toBeVisible();
    await expect(address).toHaveAttribute('title', long);
    await expectInsideTheWindow(address, 'the address');
    expect(await address.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('taller than the window, it scrolls within itself to its last row', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 390, height: 180 });
    await page.goto('/markets');
    await menuButton(page).tap();
    const box = await sheet(page).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(180);
    const shade = (edge: string) => page.getByTestId(`app-bar-sheet-scroll-shade-${edge}`);
    await expect(shade('bottom'), 'it says there is more').toBeVisible();
    await expect(shade('top')).toHaveCount(0);
    await sheetEverywhere(page).scrollIntoViewIfNeeded();
    const last = await sheetEverywhere(page).boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual(180);
    await expect(shade('top')).toBeVisible();
    await expect(shade('bottom')).toHaveCount(0);
  });

  test('widening past 640px with the sheet open closes it and gives the page back', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 640, height: 800 });
    await page.goto('/markets');
    const sort = page.getByTestId('markets-sort-select');
    await expect(menuButton(page)).toBeVisible();
    await expect(mainLinks(page)).toBeHidden();

    await menuButton(page).tap();
    await expect(sheet(page)).toBeVisible();

    await page.setViewportSize({ width: 641, height: 800 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(scrim(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeHidden();
    await expect(mainLinks(page)).toBeVisible();
    expect(await sort.evaluate((el) => el.closest('[inert]'))).toBeNull();
  });

  test.describe('on a screen that keeps the desktop floor', () => {
    test('the menu button stays in the window as the page scrolls sideways, and the sheet opens in it', async ({
      authenticatedPage: page,
    }) => {
      await page.goto(marketScreenPath(marketId, 'setup'));
      await expect(page.getByTestId('market-frame').first()).toBeVisible();
      expect(await sidewaysOverflow(page)).toBeGreaterThan(0);
      // The page scrolls, and does not widen the layout viewport and leave a thumb panning over it,
      // which no sticky or fixed box could hold still in.
      expect(await page.evaluate(() => window.innerWidth)).toBe(390);
      await expectInsideTheWindow(menuButton(page), 'the menu button before scrolling');

      await thumbSideways(page, 300);
      expect(await page.evaluate(() => window.scrollX)).toBeGreaterThan(0);
      await expectInsideTheWindow(menuButton(page), 'the menu button after scrolling');

      await menuButton(page).tap();
      await expect(sheet(page)).toBeVisible();
      expect(await inWindow(sheet(page))).toEqual({ left: 0, right: 390, windowWidth: 390 });
      await expectInsideTheWindow(sheetSignOut(page), 'Sign out');
      await expectInsideTheWindow(sheetEverywhere(page), 'Sign out everywhere');
      expect(await inWindow(scrim(page))).toEqual({ left: 0, right: 390, windowWidth: 390 });
    });

    test('the band runs the whole width the page scrolls across', async ({
      authenticatedPage: page,
    }) => {
      await page.goto(marketScreenPath(marketId, 'setup'));
      await expect(page.getByTestId('market-frame').first()).toBeVisible();
      await thumbSideways(page, 300);
      expect(await page.evaluate(() => window.scrollX)).toBeGreaterThan(0);
      const band = await inWindow(bar(page));
      expect(band.left).toBeLessThanOrEqual(0);
      expect(band.right).toBeGreaterThanOrEqual(390);
    });
  });
});

test.describe('the bar on a floored screen in a narrow desk window', () => {
  test('the account menu stays in the window, however far the page has scrolled', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.setViewportSize({ width: 800, height: 800 });
    await page.goto(marketScreenPath(marketId, 'setup'));
    await expect(accountButton(page)).toBeVisible();

    const rightEdge = () =>
      accountButton(page).evaluate((el) => ({
        right: el.getBoundingClientRect().right,
        window: document.documentElement.clientWidth,
      }));
    for (const left of [0, 10_000]) {
      await page.evaluate((x) => window.scrollTo(x, 0), left);
      const { right, window: width } = await rightEdge();
      expect(right, `scrolled to ${left}`).toBeLessThanOrEqual(width);
    }
  });
});

/**
 * Who sees the bar: a known signed-in organizer gets all of it, on every route; nobody else gets more
 * than the logo.
 */
const VIEWER = { email: 'e2e-bar-viewer@example.com', password: 'e2epassword123' };
const SIZES = [
  { name: 'at a desk', phone: false, use: { viewport: DESK } },
  {
    name: 'on a phone',
    phone: true,
    use: {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    },
  },
] as const;

const MARKET_BAR_HEIGHT = 44;
const LOOK = {
  '--brand-words': 'rgb(1, 2, 3)',
  '--bar-fill': 'rgb(11, 12, 13)',
  '--bar-edge': 'rgb(21, 22, 23)',
  '--bar-ink': 'rgb(31, 32, 33)',
  '--bar-ink-quiet': 'rgb(41, 42, 43)',
  '--bar-sign': 'rgb(51, 52, 53)',
  '--bar-halo-inset': 'inset 0 0 0 3px rgb(71, 72, 73)',
};

for (const size of SIZES) {
  test.describe(`the two bars under a look, ${size.name}`, () => {
    test.use(size.use);

    test('take its colours by their roles, and keep their heights', async ({
      authenticatedPage: page,
      request,
    }) => {
      await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
      const { marketId } = await seedMarketWithVendors(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
      );
      await page.goto(marketScreenPath(marketId, 'attendance'));
      const marketBar = page.getByTestId('market-bar');
      const openTab = page.getByTestId('market-bar-tab-attendance');
      const otherTab = page.getByTestId('market-bar-tab-setup');
      const dot = page.getByTestId('market-bar-current-dot');
      await expect(openTab).toBeVisible();
      await expect(marketBar).toHaveCSS('background-color', 'rgb(39, 35, 35)');
      await expect(otherTab).toHaveCSS('color', 'rgba(255, 255, 255, 0.72)');
      await expect(openTab).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(openTab).toHaveCSS('border-bottom-color', 'rgb(54, 130, 111)');
      await expect(dot).toHaveCSS('background-color', 'rgb(54, 130, 111)');
      const heights = async () => [
        Math.round((await bar(page).boundingBox())!.height),
        Math.round((await marketBar.boundingBox())!.height),
      ];
      expect(await heights()).toEqual([44, MARKET_BAR_HEIGHT]);

      await page.evaluate((look) => {
        for (const [role, value] of Object.entries(look))
          document.documentElement.style.setProperty(role, value);
      }, LOOK);

      await expect(marketBar).toHaveCSS('background-color', LOOK['--bar-fill']);
      await expect(marketBar).toHaveCSS(
        'background-image',
        `linear-gradient(to top, ${LOOK['--bar-edge']}, ${LOOK['--bar-edge']})`,
      );
      await expect(otherTab).toHaveCSS('color', LOOK['--bar-ink-quiet']);
      await expect(openTab).toHaveCSS('color', LOOK['--bar-ink']);
      await expect(openTab).toHaveCSS('border-bottom-color', LOOK['--bar-sign']);
      await expect(dot).toHaveCSS('background-color', LOOK['--bar-sign']);
      await otherTab.focus();
      await expect(otherTab).toHaveCSS('box-shadow', 'rgb(71, 72, 73) 0px 0px 0px 3px inset');
      expect(await heights()).toEqual([44, MARKET_BAR_HEIGHT]);

      const current = size.phone
        ? page.getByTestId('app-bar-sheet').getByRole('link', { name: 'Markets' })
        : placeLink(page, 'Markets');
      if (size.phone) await page.getByTestId('app-bar-menu-button').tap();
      await expect(current).toHaveCSS('color', LOOK['--brand-words']);
    });
  });
}

for (const size of SIZES) {
  test.describe(`who sees the bar, ${size.name}`, () => {
    test.use(size.use);

    let marketId: string;
    let marketSlug: string;
    let draftSlug: string;

    /** A person's press: a thumb's on a phone. */
    const press = (locator: Locator) => (size.phone ? locator.tap() : locator.click());
    const logoLink = (page: Page) =>
      bar(page).getByRole('link', { name: 'Conventioner, Markets', exact: true });
    const menuButton = (page: Page) => page.getByTestId('app-bar-menu-button');

    async function expectLogoAlone(page: Page): Promise<void> {
      await expect(bar(page).getByAltText('Conventioner', { exact: true })).toBeVisible();
      await expect(bar(page).getByRole('link')).toHaveCount(0);
      await expect(bar(page).getByRole('navigation')).toHaveCount(0);
      await expect(bar(page).getByRole('button')).toHaveCount(0);
    }

    /** Runs `then` with the places in sight, on a phone in the sheet the menu button opens. */
    async function withPlacesOpen(page: Page, then: () => Promise<void>): Promise<void> {
      if (size.phone) await press(menuButton(page));
      await then();
    }

    /** Everything the bar holds for an organizer, its menu closed again as it was found. */
    async function expectFullBar(page: Page, email = TEST_USER.email): Promise<void> {
      await expect(logoLink(page)).toBeVisible();
      if (size.phone) {
        await press(menuButton(page));
        const sheet = page.getByTestId('app-bar-sheet');
        await expect(sheet.getByRole('link', { name: 'Markets' })).toBeVisible();
        await expect(sheet.getByRole('link', { name: 'Organizations' })).toBeVisible();
        await expect(sheet.getByText(email)).toBeVisible();
        await expect(sheet.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
      } else {
        await expect(placeLink(page, 'Markets')).toBeVisible();
        await expect(placeLink(page, 'Organizations')).toBeVisible();
        await expect(accountButton(page)).toHaveText(email);
      }
    }

    const place = (page: Page, name: string) =>
      size.phone
        ? page.getByTestId('app-bar-sheet').getByRole('link', { name })
        : placeLink(page, name);

    async function signOutFromTheBar(page: Page): Promise<void> {
      if (size.phone) {
        await press(menuButton(page));
        await press(page.getByTestId('app-bar-sheet-sign-out'));
      } else {
        await accountButton(page).click();
        await signOutItem(page).click();
      }
    }

    /** Marks this document, so a later `expectSameDocument` says nothing reloaded it. */
    const markTheDocument = (page: Page) =>
      page.evaluate(() => {
        (window as unknown as { sameDocument: boolean }).sameDocument = true;
      });
    const expectSameDocument = async (page: Page) =>
      expect(
        await page.evaluate(
          () => (window as unknown as { sameDocument?: boolean }).sameDocument === true,
        ),
        'the page did not reload',
      ).toBe(true);

    /** Answers the shell's probe only when the test says to, so it can act while it is in flight. */
    async function holdTheProbe(page: Page): Promise<(status: number) => Promise<void>> {
      let answer: (status: number) => void = () => {};
      const answered = new Promise<number>((resolve) => {
        answer = resolve;
      });
      await page.route(/\/check-session$/, async (route) => {
        const status = await answered;
        await route.fulfill({ status, json: status === 200 ? { email: TEST_USER.email } : {} });
      });
      return async (status) => {
        const finished = page.waitForEvent('requestfinished', (request) =>
          request.url().endsWith('/check-session'),
        );
        answer(status);
        await finished;
        await settle(page);
      };
    }

    test.beforeAll(async ({ request }) => {
      ensureVerifiedUser(VIEWER.email, VIEWER.password);
      const applying = await seedApplicantMarket(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
      );
      marketId = applying.marketId;
      marketSlug = applying.marketSlug;
      // The seed leaves the owner's session on `request`.
      await grantMarketRole(request, marketId, VIEWER, 'viewer');
      const draft = await seedMarketWithVendors(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
      );
      draftSlug = marketNameToSlug(draft.marketName);
    });

    test('signed out, sign-in, a password page, a vendor page and Page not found show the logo alone', async ({
      page,
    }) => {
      const paths = [
        '/login',
        '/reset-password-request',
        vendorPagePath(marketSlug),
        '/no/such/page',
      ];
      for (const path of paths) {
        await page.goto(path);
        await expect(page.locator('main')).not.toBeEmpty();
        await expectLogoAlone(page);
      }
    });

    // The vendor page is the vendor's (T260): an organizer opening their own market's page reads it
    // as a vendor would, with none of the organizer app's way about.
    test('signed in, the vendor page shows the logo alone', async ({ authenticatedPage: page }) => {
      await page.goto(vendorPagePath(marketSlug));
      await expect(page.locator('main')).not.toBeEmpty();
      await expectLogoAlone(page);
    });

    /**
     * The market page's bar (T469): the logo, and at the row's end one link to the vendor page, a
     * thumb's target in a bar that stays one 44px row.
     */
    async function expectTheVendorLink(page: Page, words: string): Promise<void> {
      await expect(bar(page).getByAltText('Conventioner', { exact: true })).toBeVisible();
      const vendorLink = bar(page).getByRole('link');
      await expect(vendorLink).toHaveCount(1);
      await expect(vendorLink).toHaveText(words);
      await expect(vendorLink).toHaveAttribute('href', vendorPagePath(marketSlug));
      await expect(bar(page).getByRole('navigation')).toHaveCount(0);
      await expect(bar(page).getByRole('button')).toHaveCount(0);
      expect((await bar(page).boundingBox())?.height).toBe(44);
      const box = await vendorLink.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.y).toBe(0);
      const windowWidth = page.viewportSize()!.width;
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(windowWidth);
    }

    test('signed out, the market page carries Vendor sign-in to the vendor page', async ({
      page,
    }) => {
      await new MarketPage(page).goto(marketSlug);
      await expectTheVendorLink(page, 'Vendor sign-in');

      await press(bar(page).getByRole('link', { name: 'Vendor sign-in' }));
      await expect(page).toHaveURL(new RegExp(`${vendorPagePath(marketSlug)}$`));
      await expect(new VendorPage(page).emailInput).toBeVisible();
      await expectLogoAlone(page);
    });

    test('a vendor signed in in this tab reads "Your vendor page" on the market page', async ({
      page,
    }) => {
      const vendorPage = new VendorPage(page);
      await vendorPage.goto(marketSlug);
      const vendor = `e2e-bar-vendor-${size.phone ? 'phone' : 'desk'}-${Date.now()}@example.com`;
      await signInOnThePage(vendorPage, marketId, vendor);

      await new MarketPage(page).goto(marketSlug);
      await expectTheVendorLink(page, 'Your vendor page');
    });

    test('signed in, the market page carries the vendor link alone, as a vendor reads it', async ({
      authenticatedPage: page,
    }) => {
      await new MarketPage(page).goto(marketSlug);
      await expectTheVendorLink(page, 'Vendor sign-in');
    });

    test('signed out, a market page naming no market shows the logo alone', async ({ page }) => {
      await page.goto(marketPagePath('no-such-market-zz'));
      await expect(page.getByTestId('market-page-not-found')).toBeVisible();
      await expectLogoAlone(page);
    });

    test('signed in, Page not found shows the full bar with nothing current', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/no/such/page');
      await expectFullBar(page);
      await withPlacesOpen(page, async () => {
        await expect(place(page, 'Markets')).not.toHaveAttribute('aria-current');
        await expect(place(page, 'Organizations')).not.toHaveAttribute('aria-current');
      });
    });

    // A market's two addresses, its page and its vendor page, answer "Page not found" themselves for
    // a slug naming no market and for a gated market, a draft's even to its own organizer (T469).
    // That is no vendor's page, so the organizer keeps the full bar there, as at a deeper address,
    // and the market page's bar has no vendor link.
    test("signed in, a market's Page not found and a draft's pages keep the full bar", async ({
      authenticatedPage: page,
    }) => {
      for (const slug of ['no-such-market-zz', draftSlug]) {
        await page.goto(marketPagePath(slug));
        await expect(page.getByTestId('market-page-not-found')).toBeVisible();
        await expectFullBar(page);
        await expect(page.getByTestId('app-bar-vendor-link')).toHaveCount(0);

        await page.goto(vendorPagePath(slug));
        await expect(page.getByTestId('vendor-page-not-found')).toBeVisible();
        await expectFullBar(page);
      }
    });

    test("signed in on Page not found, the bar's logo and links work", async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/no/such/page');
      await press(logoLink(page));
      await page.waitForURL(/\/markets$/);

      await page.goto('/no/such/page');
      await withPlacesOpen(page, () => press(place(page, 'Organizations')));
      await page.waitForURL(/\/organizations$/);

      await page.goto('/no/such/page');
      await withPlacesOpen(page, () => press(place(page, 'Markets')));
      await page.waitForURL(/\/markets$/);
    });

    test('Sign out from Page not found leaves sign-in with the logo alone, with no reload', async ({
      pageSignedInByTheForm: page,
    }) => {
      await page.goto('/no/such/page');
      await expectFullBar(page);
      await markTheDocument(page);

      await signOutFromTheBar(page);

      await page.waitForURL(/\/login$/);
      await expectLogoAlone(page);
      await expectSameDocument(page);
    });

    test('a 401 mid-work leaves sign-in with the logo alone, with no reload', async ({
      pageSignedInByTheForm: page,
    }) => {
      await page.goto('/markets');
      await expectFullBar(page);
      await markTheDocument(page);
      await page.route(/\/organizations/, (route) =>
        ['xhr', 'fetch'].includes(route.request().resourceType())
          ? route.fulfill({ status: 401, json: {} })
          : route.continue(),
      );

      await withPlacesOpen(page, () => press(place(page, 'Organizations')));

      await page.waitForURL(/\/login\?.*ended=1/);
      await expectLogoAlone(page);
      await expectSameDocument(page);
    });

    for (const status of [401, 403]) {
      test(`a probe answering ${status} leaves sign-in with the logo alone, with no reload`, async ({
        pageSignedInByTheForm: page,
      }) => {
        const answer = await holdTheProbe(page);
        await page.goto('/markets');
        await expect(logoLink(page)).toBeVisible();
        await markTheDocument(page);

        await answer(status);

        await page.waitForURL(/\/login\?/);
        await expectLogoAlone(page);
        await expectSameDocument(page);
      });

      // The bar stands before the probe has answered, so a person can sign out under it. That answer
      // is about a session already over: it brings back neither the bar nor a note of a session ended.
      test(`signing out with the probe in flight, its later ${status} changes nothing`, async ({
        pageSignedInByTheForm: page,
      }) => {
        const answer = await holdTheProbe(page);
        await page.goto('/markets');
        await expect(logoLink(page)).toBeVisible();

        await signOutFromTheBar(page);
        await page.waitForURL(/\/login$/);

        await answer(status);

        await expect(page).toHaveURL(/\/login$/);
        await expectLogoAlone(page);
        expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
      });
    }

    test('signing out with the probe in flight, its later 200 brings nothing back', async ({
      pageSignedInByTheForm: page,
    }) => {
      const answer = await holdTheProbe(page);
      await page.goto('/markets');
      await expect(logoLink(page)).toBeVisible();

      await signOutFromTheBar(page);
      await page.waitForURL(/\/login$/);

      await answer(200);

      await expectLogoAlone(page);
      expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
    });

    test('signing in shows the full bar at once, with no reload', async ({ page }) => {
      const login = new LoginPage(page);
      await login.goto();
      await expectLogoAlone(page);
      await markTheDocument(page);

      await login.signIn(TEST_USER.email, TEST_USER.password);
      await login.waitForMarkets();

      await expectFullBar(page);
      await expectSameDocument(page);
    });

    test('a stale stored user on Page not found shows the full bar, and its links lead to sign-in', async ({
      pageSignedInByTheForm: page,
    }) => {
      // A read still in flight when the cookies go answers 401, which ends the session in the
      // browser too, and then the stored user this test is about is gone.
      await page.waitForLoadState('networkidle');
      await page.context().clearCookies();
      await page.goto('/no/such/page');
      await expect(logoLink(page)).toBeVisible();

      await withPlacesOpen(page, () => press(place(page, 'Markets')));

      await page.waitForURL(/\/login\?/);
      await expectLogoAlone(page);
    });

    test("a Viewer's bar is the same as an Owner's", async ({ pageSignedInByTheForm: page }) => {
      await page.route('**/check-session', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });

      /** The bar as a person reads it, with the one thing that differs, whose it is, taken out. */
      const readTheBar = async (email: string, siteAdmin: boolean) => {
        await page.goto(marketScreenPath(marketId, 'stats'));
        await expect(marketTitle(page)).toBeVisible();
        if (size.phone) await press(menuButton(page));
        if (siteAdmin)
          await expect(bar(page).getByRole('link', { name: 'Approvals' })).toBeVisible();
        const read = (await bar(page).ariaSnapshot()).split(email).join('<address>');
        if (size.phone) await page.keyboard.press('Escape');
        return read;
      };

      const approvals = /\n\s*- link "Approvals":\n\s*- \/url: \/organizations\/approvals/;
      const ownersWhole = await readTheBar(TEST_USER.email, true);
      expect(ownersWhole).toContain('<address>');
      expect(ownersWhole).toMatch(approvals);
      const owners = ownersWhole.replace(approvals, '');
      await signOutFromTheBar(page);
      await page.waitForURL(/\/login$/);

      const login = new LoginPage(page);
      await login.signIn(VIEWER.email, VIEWER.password);
      await login.waitForMarkets();

      const viewers = await readTheBar(VIEWER.email, false);
      expect(viewers).not.toMatch(approvals);
      expect(viewers).toBe(owners);
    });

    test('an organizer with no organization has the same bar', async ({ page }) => {
      const login = new LoginPage(page);
      await login.login(NO_ORG_USER.email, NO_ORG_USER.password);
      await login.waitForMarkets();

      await expectFullBar(page, NO_ORG_USER.email);
    });

    test('a session that ends in another tab ends the bar here, and the next account names itself', async ({
      pageSignedInByTheForm: page,
    }) => {
      await page.goto('/markets');
      await expectFullBar(page);
      await markTheDocument(page);

      const other = await page.context().newPage();
      await other.goto('/markets');
      if (size.phone) {
        await press(menuButton(page));
        await expect(page.getByTestId('app-bar-sheet')).toBeVisible();
      }
      await signOutFromTheBar(other);
      await other.waitForURL(/\/login$/);

      // This tab made no navigation, and it does not go on naming an account that has gone.
      await expectLogoAlone(page);
      await expect(page.getByTestId('app-bar-sheet')).toHaveCount(0);
      await expect(page.locator('main')).not.toHaveAttribute('inert');

      const signIn = new LoginPage(other);
      await signIn.login(NO_ORG_USER.email, NO_ORG_USER.password);
      await signIn.waitForMarkets();

      await expectFullBar(page, NO_ORG_USER.email);
      await expectSameDocument(page);
    });

    test('Page not found offers Sign in signed out', async ({ page }) => {
      await page.goto('/no/such/page');
      const notFound = page.getByTestId('page-not-found');
      await expect(notFound.getByRole('button', { name: 'Markets' })).toHaveCount(0);

      await press(notFound.getByRole('button', { name: 'Sign in' }));

      await page.waitForURL(/\/login$/);
    });

    test('Page not found leads a signed-in organizer to Markets', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/no/such/page');
      const notFound = page.getByTestId('page-not-found');
      await expect(notFound.getByRole('button', { name: 'Sign in' })).toHaveCount(0);

      await press(notFound.getByRole('button', { name: 'Markets' }));

      await page.waitForURL(/\/markets$/);
    });

    // The probe follows the route, not the window, so the phone would repeat the desk.
    if (!size.phone) {
      test('the shell makes no session probe on a public page, signed in or out', async ({
        page,
      }) => {
        let probes = 0;
        page.on('request', (request) => {
          if (request.url().endsWith('/check-session')) probes += 1;
        });
        const visit = async (paths: string[]) => {
          for (const path of paths) {
            await page.goto(path);
            await page.waitForLoadState('networkidle');
            expect(probes, path).toBe(0);
          }
        };

        await visit([
          '/login',
          '/reset-password-request',
          marketPagePath(marketSlug),
          '/no/such/page',
        ]);

        const login = new LoginPage(page);
        await login.login(TEST_USER.email, TEST_USER.password);
        await login.waitForMarkets();
        probes = 0;
        await visit(['/reset-password-request', marketPagePath(marketSlug), '/no/such/page']);

        // That the count can move at all: an organizer's page does probe.
        await page.goto('/markets');
        await expect.poll(() => probes).toBe(1);
      });
    }
  });
}

// Where signing in lands follows the address alone, never the window, so it runs at the desk; a
// phone's sign-in is walked by every phone test that signs in through the page.
test.describe('where signing in lands', () => {
  test.use({ viewport: DESK });

  const expectAtMarkets = async (page: Page) => {
    await expect(page).toHaveURL((url) => url.pathname === '/markets' && url.search === '');
    await expect(page.getByTestId('markets-result-count')).toBeVisible();
  };

  test('by password, on Markets', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.signIn(TEST_USER.email, TEST_USER.password);

    await expectAtMarkets(page);
  });

  test('by a code, on Markets', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    // No email leaves the stack: the code is asked for as usual, and set where the server keeps it.
    await page.route('**/request-otp', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ msg: 'A sign-in code has been sent to your email.' }),
      }),
    );
    await login.switchToOtp();
    await login.otpEmailInput.fill(TEST_USER.email);
    await login.otpSubmitButton.click();
    await expect(login.otpCodeInput).toBeVisible();
    plantSignInCode(TEST_USER.email, '246810');
    await login.otpCodeInput.fill('246810');
    await login.otpSubmitButton.click();

    await expectAtMarkets(page);
  });

  test('with a next, back on that page', async ({ page }) => {
    await page.goto('/organizations');
    await page.waitForURL(/\/login\?next=/);

    await new LoginPage(page).signIn(TEST_USER.email, TEST_USER.password);

    await page.waitForURL((url) => url.pathname === '/organizations');
  });

  test('with a next of another site, on Markets', async ({ page }) => {
    await page.goto('/login?next=%2F%2Fevil.example%2Fmarkets');

    await new LoginPage(page).signIn(TEST_USER.email, TEST_USER.password);

    await expectAtMarkets(page);
    expect(new URL(page.url()).host).not.toBe('evil.example');
  });

  for (const address of ['/', '/dashboard']) {
    test(`${address} forwards a signed-in organizer to Markets`, async ({
      authenticatedPage: page,
    }) => {
      await page.goto(address);

      await expectAtMarkets(page);
    });

    test(`${address} signed out leads through sign-in to Markets`, async ({ page }) => {
      await page.goto(address);
      await page.waitForURL(/\/login\?next=/);
      expect(new URL(page.url()).searchParams.get('next')).toBe('/markets');

      await new LoginPage(page).signIn(TEST_USER.email, TEST_USER.password);

      await expectAtMarkets(page);
    });
  }

  test('a signed-in visit to sign-in forwards to Markets', async ({
    pageSignedInByTheForm: page,
  }) => {
    await page.goto('/login');

    await expectAtMarkets(page);
  });

  test('a bookmark of the old page, carried through sign-in, lands on Markets', async ({
    page,
  }) => {
    await page.goto('/login?next=%2Fdashboard');

    await new LoginPage(page).signIn(TEST_USER.email, TEST_USER.password);

    await expectAtMarkets(page);
  });
});

for (const size of SIZES) {
  test.describe(`Connected apps, ${size.name}`, () => {
    test.use(size.use);

    test('is the first entry of the account menu and reaches the page', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/markets');
      if (size.phone) {
        await page.getByTestId('app-bar-menu-button').tap();
        await page.getByTestId('app-bar-sheet').getByRole('link', { name: 'Connected apps' }).tap();
      } else {
        await accountButton(page).click();
        await connectedAppsItem(page).click();
      }
      await page.waitForURL(/\/account\/connected-apps$/);
      await expect(page.getByTestId('connected-apps-heading')).toHaveText('Connected apps');
    });
  });
}

for (const size of SIZES) {
  test.describe(`Change password, ${size.name}`, () => {
    test.use(size.use);

    const press = (locator: Locator) => (size.phone ? locator.tap() : locator.click());
    const emailField = (page: Page) => page.getByTestId('password-reset-request-email-input');
    const backLink = (page: Page) => page.getByTestId('password-reset-request-back-link');

    async function chooseChangePassword(page: Page): Promise<void> {
      if (size.phone) {
        await press(page.getByTestId('app-bar-menu-button'));
        await press(
          page.getByTestId('app-bar-sheet').getByRole('link', { name: 'Change password' }),
        );
      } else {
        await press(accountButton(page));
        await press(changePasswordItem(page));
      }
    }

    test('marks no place current on the reset page, Change password among them', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/reset-password-request');
      await expect(emailField(page)).toHaveValue(TEST_USER.email);

      if (size.phone) await press(page.getByTestId('app-bar-menu-button'));
      await expect(bar(page).locator('[aria-current="page"]')).toHaveCount(0);

      if (!size.phone) return;
      const row = page.getByTestId('app-bar-sheet').getByRole('link', { name: 'Change password' });
      const mark = await row.evaluate((el) => getComputedStyle(el, '::before').content);
      expect(mark).toBe('none');
    });

    test('opens the reset page with the address filled in and editable, and not in the address', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/markets');
      await chooseChangePassword(page);

      await expect(emailField(page)).toHaveValue(TEST_USER.email);
      const here = new URL(page.url());
      expect(here.pathname).toBe('/reset-password-request');
      expect(here.search).toBe('');
      expect(here.hash).toBe('');
      await expect(page.getByTestId('app-bar-sheet')).toHaveCount(0);

      await emailField(page).fill('someone-else@example.com');
      await expect(emailField(page)).toHaveValue('someone-else@example.com');
    });

    test('chosen on the reset page itself, it stays there and the menu closes', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/reset-password-request');
      await chooseChangePassword(page);
      await expect(page).toHaveURL(/\/reset-password-request$/);
      await expect(page.getByTestId('app-bar-sheet')).toHaveCount(0);
      await expect(accountMenu(page)).toBeHidden();
    });

    test('says only what is true of someone signed in, and leads back to Markets', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/reset-password-request');
      await expect(page.getByText('Enter your email address')).toHaveCount(0);
      await expect(backLink(page)).toHaveText('Back to Markets');
      await press(backLink(page));
      await expect(page).toHaveURL(/\/markets$/);
    });

    test('a link that is refused keeps the session and still leads back to Markets', async ({
      authenticatedPage: page,
    }) => {
      await page.goto('/reset-password?token=a-token-no-one-holds');
      await page.getByTestId('password-reset-new-password-input').fill('E2eLinksNew456!');
      await page.getByTestId('password-reset-confirm-password-input').fill('E2eLinksNew456!');
      await press(page.getByTestId('password-reset-submit-button'));
      await expect(page.getByTestId('password-reset-error-message')).toBeVisible();

      const back = page.getByTestId('password-reset-back-link');
      await expect(back).toHaveText('Back to Markets');
      await press(back);
      await expect(page).toHaveURL(/\/markets$/);
      await expect(page.getByTestId('login-session-ended')).toHaveCount(0);
    });

    test('signed out, the field is empty and the page leads back to sign in', async ({ page }) => {
      await page.goto('/reset-password-request');
      await expect(emailField(page)).toHaveValue('');
      await expect(page.getByText('Enter your email address')).toBeVisible();
      await expect(backLink(page)).toHaveText('Back to sign in');
      await press(backLink(page));
      await expect(page).toHaveURL(/\/login$/);

      await page.goto('/reset-password?token=a-token-no-one-holds');
      await expect(page.getByTestId('password-reset-back-link')).toHaveText('Back to sign in');
    });
  });
}
