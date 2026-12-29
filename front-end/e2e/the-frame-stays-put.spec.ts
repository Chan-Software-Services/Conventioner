import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  ensureTestOrg,
  seedMarketWithVendors,
  seedPublishedMarketWithAssignments,
} from './helpers/seeds';
import { seedFormlessPhaseMarket } from './helpers/seedPhaseMarket';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import type { Page } from '@playwright/test';

const PINS_AND_EVERY_TAB_SCROLLS_HEIGHT = 400;
const PAGE_BOTTOM_GUTTER_PX = 24;
const SHORT_ENOUGH_THAT_THE_DOOR_SCROLLS_ITS_RAIL_AWAY = 400;

async function frameGeometry(page: Page) {
  return page.evaluate(() => {
    const appBar = document.querySelector('.app-container > header') as HTMLElement;
    const frame = document.querySelector('[data-testid="market-frame"]') as HTMLElement;
    const bar = document.querySelector('[data-testid="market-bar"]') as HTMLElement;
    const rail = document.querySelector('[data-testid="phase-rail"]') as HTMLElement;
    return {
      frameTop: Math.round(frame.getBoundingClientRect().top),
      barTop: Math.round(bar.getBoundingClientRect().top),
      appBarBottom: Math.round(appBar.getBoundingClientRect().bottom),
      railBottom: Math.round(rail.getBoundingClientRect().bottom),
      scrolled: Math.round(window.scrollY),
    };
  });
}

async function scrollToBottom(page: Page) {
  await page
    .waitForFunction(
      () => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        return window.scrollY > 0;
      },
      null,
      { timeout: 2000 },
    )
    .catch(() => undefined);
}

test.describe('The frame stays put', () => {
  let marketId: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  test('on every tab, scrolling leaves the name, the tabs and the whole rail under the app bar', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: PINS_AND_EVERY_TAB_SCROLLS_HEIGHT });

    for (const tab of ['setup', 'form', 'applications', 'settings']) {
      await page.goto(marketSetupPath(marketId, tab));
      await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
      await scrollToBottom(page);

      const { frameTop, appBarBottom, scrolled } = await frameGeometry(page);
      expect(scrolled, `the ${tab} tab did not scroll, so this proves nothing`).toBeGreaterThan(0);
      expect(frameTop, `the frame left the app bar on the ${tab} tab`).toBe(appBarBottom);
      await expect(page.getByTestId('market-bar-title')).toBeInViewport();
      await expect(page.getByTestId('market-bar-tab-setup')).toBeInViewport();
      await expect(page.getByTestId('phase-rail')).toBeInViewport({ ratio: 1 });
    }
  });

  test('the tabs are called what the glossary calls them', async ({ authenticatedPage: page }) => {
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('market-bar-tab-assignment')).toHaveText('Assignment');
    await expect(page.getByText('Assignment Results')).toHaveCount(0);
  });

  test('switching tab while scrolled lands at the new tab’s top, nothing hidden under the frame', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 500 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
    await scrollToBottom(page);

    await page.getByTestId('market-bar-tab-assignment').click();

    const { scrolled } = await frameGeometry(page);
    expect(scrolled).toBe(0);
  });

  test('a short tab still fills the window', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(marketSetupPath(marketId, 'applications'));
    await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });

    const gap = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="market-frame-card"]') as HTMLElement;
      return Math.round(window.innerHeight - card.getBoundingClientRect().bottom);
    });
    expect(gap).toBeLessThanOrEqual(PAGE_BOTTOM_GUTTER_PX);
  });

  test('a refused step’s reason is pinned with the rail, under its button', async ({
    authenticatedPage: page,
    request,
  }) => {
    const blocked = await seedFormlessPhaseMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      false,
    );
    await page.setViewportSize({ width: 1920, height: 700 });
    await page.goto(marketSetupPath(blocked.marketId, 'setup'));
    await expect(page.getByTestId('phase-transition-applications')).toBeDisabled();
    const blockers = page.getByTestId('phase-rail-next');
    await expect(blockers).toBeVisible({ timeout: 10000 });

    await scrollToBottom(page);

    const { frameTop, appBarBottom } = await frameGeometry(page);
    expect(frameTop).toBe(appBarBottom);
    await expect(blockers).toBeInViewport({ ratio: 1 });
  });

  test('on Tables, Attendance and Vendors the frame stays put and the page is the only scroller', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: PINS_AND_EVERY_TAB_SCROLLS_HEIGHT });

    for (const screen of ['assignments', 'attendance', 'vendors'] as const) {
      await page.goto(marketScreenPath(marketId, screen));
      await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
      await page.waitForLoadState('networkidle');

      const boxed = await page.evaluate(() =>
        Array.from(document.querySelectorAll('*'))
          .filter((el) => {
            const style = getComputedStyle(el);
            return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 24;
          })
          .map((el) => el.className.toString().split(' ')[0] || el.tagName),
      );
      expect(boxed, `${screen} scrolls inside a box`).toEqual([]);

      await scrollToBottom(page);
      const { frameTop, appBarBottom, scrolled } = await frameGeometry(page);
      expect(scrolled, `${screen} did not scroll, so this proves nothing`).toBeGreaterThan(0);
      expect(frameTop, `the frame left the app bar on ${screen}`).toBe(appBarBottom);
      await expect(page.getByTestId('phase-rail')).toBeInViewport({ ratio: 1 });
    }
  });

  test('on a phone only the market bar stays under the app bar, and the page is the only scroller', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({
      width: 390,
      height: SHORT_ENOUGH_THAT_THE_DOOR_SCROLLS_ITS_RAIL_AWAY,
    });

    for (const screen of ['attendance', 'tools'] as const) {
      await page.goto(marketScreenPath(marketId, screen));
      await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
      await page.waitForLoadState('networkidle');

      const boxed = await page.evaluate(() =>
        Array.from(document.querySelectorAll('*'))
          .filter((el) => {
            const style = getComputedStyle(el);
            return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 24;
          })
          .map((el) => el.className.toString().split(' ')[0] || el.tagName),
      );
      expect(boxed, `${screen} scrolls inside a box`).toEqual([]);

      const atTop = await frameGeometry(page);
      await scrollToBottom(page);
      const { barTop, appBarBottom, railBottom, scrolled } = await frameGeometry(page);
      expect(scrolled, `${screen} did not scroll, so this proves nothing`).toBeGreaterThan(0);
      expect(barTop, `the market bar left the app bar on ${screen}`).toBe(appBarBottom);
      expect(railBottom, `the rail did not scroll with the page on ${screen}`).toBe(
        atTop.railBottom - scrolled,
      );
      if (screen === 'attendance') {
        expect(railBottom, 'the rail is still in the window at the door').toBeLessThanOrEqual(0);
      }
      await expect(page.getByTestId('market-bar-tabs')).toBeInViewport();
    }
  });

  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 800 },
  ]) {
    test(`no box inside any market screen scrolls or clips its content, at ${size.width}px`, async ({
      authenticatedPage: page,
    }) => {
      const screens = [
        ...['setup', 'form', 'applications', 'settings'].map((tab) =>
          marketSetupPath(marketId, tab),
        ),
        ...(['assignments', 'attendance', 'vendors', 'payments', 'tools', 'stats'] as const).map(
          (s) => marketScreenPath(marketId, s),
        ),
      ];
      await page.setViewportSize(size);
      for (const path of screens) {
        await page.goto(path);
        await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
        await page.waitForLoadState('networkidle');

        const clipped = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll('[data-testid="market-frame-card"] *:not(.visually-hidden)'),
          )
            .filter((el) => {
              const style = getComputedStyle(el);
              return style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1;
            })
            .map(
              (el) =>
                `${el.tagName.toLowerCase()}.${el.className.toString().split(' ')[0]} ` +
                `(${el.clientHeight} of ${el.scrollHeight}px)`,
            ),
        );
        expect(clipped, `${path} at ${size.width}px`).toEqual([]);
      }
    });
  }

  test('every market screen is one width', async ({ authenticatedPage: page }) => {
    const screens = [
      marketSetupPath(marketId, 'setup'),
      marketSetupPath(marketId, 'settings'),
      ...(['assignments', 'attendance', 'vendors', 'payments', 'tools', 'stats'] as const).map(
        (s) => marketScreenPath(marketId, s),
      ),
    ];
    for (const size of [
      { width: 1920, height: 1080 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(size);
      const widths: Record<string, number> = {};
      for (const path of screens) {
        await page.goto(path);
        await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
        widths[path] = await page
          .getByTestId('market-frame-card')
          .evaluate((el) => Math.round(el.getBoundingClientRect().width));
      }
      expect(new Set(Object.values(widths)).size, JSON.stringify(widths)).toBe(1);
    }
  });

  test('a long market name is whole where it fits, and ellipsed with its full name where not', async ({
    authenticatedPage: page,
    request,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    const ordinary = page.getByTestId('market-bar-title');
    await expect(ordinary).toBeVisible({ timeout: 15000 });
    expect(await ordinary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    const name = `The Riverside Night Market of Handmade Goods and Small Batch Makers ${Date.now()}`;
    const long = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { name },
    );
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(marketSetupPath(long.marketId, 'setup'));
    const title = page.getByTestId('market-bar-title');
    await expect(title).toBeVisible({ timeout: 15000 });

    await expect(title).toHaveAttribute('title', name);

    expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const fits = await page
      .getByTestId('app-bar')
      .evaluate((bar) => bar.scrollWidth <= bar.clientWidth);
    expect(fits, 'the name pushed the links out of the bar').toBe(true);
    await expect(page.getByTestId('market-bar-tab-assignment')).toBeInViewport({ ratio: 1 });
  });

  test('the vendor search stays in view with the frame', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 1920, height: 500 });
    await page.goto(marketScreenPath(marketId, 'vendors'));
    await expect(page.getByTestId('vendors-search-input')).toBeVisible({ timeout: 15000 });
    await scrollToBottom(page);

    await expect(page.getByTestId('vendors-search-input')).toBeInViewport();
  });
});
