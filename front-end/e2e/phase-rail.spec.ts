import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  vendorPagePath,
} from './helpers/marketScreens';
import { seedAssignedMarket, type AssignedSeedResult } from './helpers/seedAssignedMarket';
import { seedApplication } from './helpers/seedApplication';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import { savePlan } from './helpers/savePlan';
import {
  completePlan,
  marketNameToSlug,
  seedPublishedMarketWithAssignments,
  publishResults,
} from './helpers/seeds';
import type { Locator } from '@playwright/test';

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not rendered');
  return b;
}

const PLAN = completePlan();
const SMALLEST_RAIL_GAP_SPACE_2_PX = 8;

test.describe('The phase rail', () => {
  let seed: AssignedSeedResult;

  test.beforeAll(async ({ request }) => {
    seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      name: `Example Holiday Makers Fair December ${Date.now()}`,
    });
  });

  async function seedPublishedMarket(page: import('@playwright/test').Page) {
    return seedPublishedMarketWithAssignments(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'csv', namePrefix: 'Example Holiday Makers Fair December' },
    );
  }

  test('is below the header on every market screen', async ({ authenticatedPage: page }) => {
    for (const path of [
      marketSetupPath(seed.marketId, 'setup'),
      marketScreenPath(seed.marketId, 'assignments'),
      marketScreenPath(seed.marketId, 'vendors'),
      marketScreenPath(seed.marketId, 'attendance'),
      marketScreenPath(seed.marketId, 'stats'),
    ]) {
      await page.goto(path);
      const rail = page.getByTestId('phase-rail');
      await expect(rail, `no rail on ${path}`).toBeVisible({ timeout: 15000 });
      await expect(rail.getByTestId('phase-rail-current')).toHaveText(/Assignment/);
    }
  });

  test('no two adjacent labels overlap at 1920x1080 with a long address', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });

    await publishResults(page.request, APP_API, TEST_USER.email, seed.marketId);
    await page.request.post(`${APP_API}/markets/${seed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'market_days' },
    });

    await page.goto(marketSetupPath(seed.marketId, 'setup'));
    const chip = page.getByTestId('phase-rail-vendor-page');
    await expect(chip).toBeVisible({ timeout: 15000 });
    const url = (await page.getByTestId('phase-rail-vendor-page-link').getAttribute('href')) ?? '';
    expect(url.length).toBeGreaterThan(60);

    const smallestGap = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('.phase-step-label')).map((el) =>
        el.getBoundingClientRect(),
      );
      let smallest = Infinity;
      for (let i = 1; i < boxes.length; i += 1) {
        smallest = Math.min(smallest, boxes[i].left - (boxes[i - 1].left + boxes[i - 1].width));
      }
      return smallest;
    });
    expect(smallestGap).toBeGreaterThan(0);
  });

  test("the market page's and the vendor page's addresses are on the rail once published, and each copies in one action", async ({
    authenticatedPage: page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const published = await seedPublishedMarket(page);
    await page.goto(marketSetupPath(published.marketId, 'setup'));
    await expect(page.getByTestId('phase-rail-checkin')).toHaveCount(0);

    await expect(page.getByTestId('phase-rail-vendor-page')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId(/^phase-rail-(market|vendor)-page$/)).toHaveCount(2);
    expect(
      await page
        .getByTestId(/^phase-rail-(market|vendor)-page$/)
        .evaluateAll((chips) => chips.map((chip) => chip.getAttribute('data-testid'))),
    ).toEqual(['phase-rail-market-page', 'phase-rail-vendor-page']);

    const urls: Record<string, string> = {};
    for (const [testId, label, path] of [
      ['phase-rail-market-page', 'Market page', marketPagePath(published.marketSlug)],
      ['phase-rail-vendor-page', 'Vendor page', vendorPagePath(published.marketSlug)],
    ] as const) {
      const chip = page.getByTestId(testId);
      await expect(chip).toContainText(label);
      const link = page.getByTestId(`${testId}-link`);
      const url = (await link.getAttribute('href')) ?? '';
      expect(new URL(url).pathname).toBe(path);
      await expect(link).toHaveAttribute('title', url);

      await page.getByTestId(`${testId}-copy`).click();
      await expect(page.getByTestId(`${testId}-copy`)).toHaveText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      urls[testId] = url;
    }

    await page.goto(new URL(urls['phase-rail-market-page']).pathname);
    await expect(page.getByTestId('market-page-notice-line')).toHaveText(
      "The map isn't published yet.",
      { timeout: 15000 },
    );
    await page.goto(new URL(urls['phase-rail-vendor-page']).pathname);
    await expect(page.getByTestId('vendor-page-market-name')).toBeVisible({ timeout: 15000 });
  });

  test("a CSV market carries the market's chips once its results are out, and a form market from applications", async ({
    authenticatedPage: page,
  }) => {
    const csvMarket = await seedPublishedMarket(page);
    const formMarket = await seedPhaseMarket(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
    );
    await savePlan(page.request, APP_API, TEST_USER.email, formMarket.marketId, PLAN, 'form');
    const opened = await page.request.post(`${APP_API}/markets/${formMarket.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'applications' },
    });
    expect(opened.ok(), await opened.text()).toBeTruthy();

    await page.goto(marketSetupPath(csvMarket.marketId, 'setup'));
    await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-market-page-link')).toHaveAttribute(
      'href',
      new RegExp(`${marketPagePath(csvMarket.marketSlug)}$`),
    );
    await expect(page.getByTestId('phase-rail-vendor-page-link')).toHaveAttribute(
      'href',
      new RegExp(`${vendorPagePath(csvMarket.marketSlug)}$`),
    );

    await page.goto(marketSetupPath(formMarket.marketId, 'setup'));

    const chip = page.getByTestId('phase-rail-vendor-page');
    await expect(chip).toBeVisible({ timeout: 15000 });
    const formSlug = marketNameToSlug(formMarket.marketName);
    await expect(page.getByTestId('phase-rail-market-page-link')).toHaveAttribute(
      'href',
      new RegExp(`${marketPagePath(formSlug)}$`),
    );
    await expect(page.getByTestId('phase-rail-vendor-page-link')).toHaveAttribute(
      'href',
      new RegExp(`${vendorPagePath(formSlug)}$`),
    );
  });

  test('archiving states in words that the market is over', async ({ authenticatedPage: page }) => {
    const published = await seedPublishedMarket(page);
    const archived = await page.request.post(
      `${APP_API}/markets/${published.marketId}/transition`,
      {
        headers: { 'Content-Type': 'application/json' },
        data: { toPhase: 'archived' },
      },
    );
    expect(archived.ok(), await archived.text()).toBeTruthy();
    await page.goto(marketSetupPath(published.marketId, 'setup'));

    const frozen = page.getByTestId('phase-rail-frozen');
    await expect(frozen).toBeVisible({ timeout: 15000 });
    await expect(frozen).toContainText('This market is archived');
    await expect(frozen).toContainText('It was published and ran its market days.');
    await expect(page.locator('[data-phase="market_days"]')).toHaveAttribute('data-state', 'done');
    await expect(page.locator('[data-forward]')).toHaveCount(0);
  });
});

test.describe('The phase rail on a phone', () => {
  let seed: { marketId: string; marketSlug: string };

  test.beforeAll(async ({ request }) => {
    seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form' },
    );
  });

  test.use({ viewport: { width: 390, height: 844 } });

  test('leaves the door its screen: the list starts within the top 290px', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(seed.marketId, 'attendance'));
    await expect(page.getByTestId('attendance-summary')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-menu-button')).toBeVisible();

    const door = page.locator('[data-testid="market-frame"] + *');
    expect((await box(door)).y).toBeLessThanOrEqual(290);
  });

  test('offers each address in More…: its name as the link, and Copy, 44px targets', async ({
    authenticatedPage: page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(marketScreenPath(seed.marketId, 'attendance'));
    await page.getByTestId('phase-rail-menu-button').click();
    const menu = page.getByTestId('phase-rail-menu');
    await expect(menu).toBeVisible();
    const inside = await box(menu);
    expect(inside.x, 'the menu starts inside the window').toBeGreaterThanOrEqual(0);
    expect(inside.x + inside.width, 'and ends inside it').toBeLessThanOrEqual(390);

    for (const [testId, name, end] of [
      ['phase-rail-market-page', 'Market page', marketPagePath(seed.marketSlug)],
      ['phase-rail-vendor-page', 'Vendor page', vendorPagePath(seed.marketSlug)],
    ] as const) {
      const row = menu.getByTestId(testId);
      const link = row.getByRole('menuitem', { name, exact: true });
      const href = (await link.getAttribute('href')) ?? '';
      expect(href.endsWith(end), href).toBe(true);
      await expect(link).toHaveAttribute('title', href);
      await expect(row).not.toContainText(new URL(href).host);
      const copy = page.getByTestId(`${testId}-copy`);
      for (const target of [link, copy]) {
        const size = await box(target);
        expect(size.height, `${testId} is a 44px target`).toBeGreaterThanOrEqual(44);
      }
      const linkBox = await box(link);
      const copyBox = await box(copy);
      expect(linkBox.x + linkBox.width, 'Copy is after the link').toBeLessThanOrEqual(
        copyBox.x + 1,
      );
      expect(copyBox.x + copyBox.width, 'and inside the menu').toBeLessThanOrEqual(
        inside.x + inside.width,
      );

      await copy.click();
      await expect(copy).toHaveAccessibleName(`Copied ${name.toLowerCase()} address`);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(href);
    }
  });

  test('stands the next step on its own line, a 44px target', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(seed.marketId, 'tools'));
    const sentence = await box(page.getByTestId('phase-rail-next'));
    const link = await box(page.getByTestId('phase-rail-next-link'));
    expect(link.height).toBeGreaterThanOrEqual(44);
    expect(link.x).toBe(sentence.x);
    expect(link.y).toBeGreaterThan(sentence.y);
  });

  test('shows the whole address again past the phone break', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(marketScreenPath(seed.marketId, 'attendance'));
    for (const [testId, end] of [
      ['phase-rail-market-page', marketPagePath(seed.marketSlug)],
      ['phase-rail-vendor-page', vendorPagePath(seed.marketSlug)],
    ] as const) {
      const link = page.getByTestId(testId).getByRole('link');
      await expect(link).toHaveText(new RegExp(`${end}$`), { timeout: 15000 });
    }
  });
});

test.describe("The rail's end wraps only when it must", () => {
  let doorSeed: { marketId: string };
  let openSeed: { marketId: string };
  let draftSeed: { marketId: string };
  let reviewSeed: { marketId: string };

  test.beforeAll(async ({ request }) => {
    doorSeed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form', namePrefix: 'Example Makers Fair At The Old Riverside Warehouse' },
    );
    openSeed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await savePlan(request, BACKEND_URL, TEST_USER.email, openSeed.marketId, PLAN, 'form');
    const opened = await request.post(`${BACKEND_URL}/markets/${openSeed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'applications' },
    });
    expect(opened.ok(), await opened.text()).toBeTruthy();
    seedApplication(openSeed.marketId);

    draftSeed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await savePlan(request, BACKEND_URL, TEST_USER.email, draftSeed.marketId, {
      ...PLAN,
      marketDates: [],
    });
    reviewSeed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    seedApplication(reviewSeed.marketId);
    const reviewing = await request.post(
      `${BACKEND_URL}/markets/${reviewSeed.marketId}/transition`,
      {
        headers: { 'Content-Type': 'application/json' },
        data: { toPhase: 'applications' },
      },
    );
    expect(reviewing.ok(), await reviewing.text()).toBeTruthy();
  });

  async function theEnd(page: import('@playwright/test').Page) {
    await expect(page.getByTestId('phase-rail-menu-button')).toBeVisible({ timeout: 15000 });
    const rail = page.getByTestId('phase-rail');
    const items = await rail
      .locator(
        [
          '[data-testid="phase-rail-market-page"]',
          '[data-testid="phase-rail-vendor-page"]',
          '[data-testid="phase-rail-fix"]',
          '[data-testid^="phase-transition-"]',
          '[data-testid="phase-rail-menu-button"]',
        ].join(', '),
      )
      .evaluateAll((els) =>
        els.map((el) => {
          const b = el.getBoundingClientRect();
          return {
            id: el.getAttribute('data-testid'),
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
          };
        }),
      );
    const right = await rail.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return b.right - parseFloat(getComputedStyle(el).paddingRight);
    });
    return { items, right };
  }

  async function expectMoreNotAlone(page: import('@playwright/test').Page, where: string) {
    const { items } = await theEnd(page);
    const more = items[items.length - 1];
    const beside = items.filter(
      (i) => i !== more && i.y < more.y + more.height && more.y < i.y + i.height,
    );
    expect(
      beside.length,
      `More… alone on its row ${where}: ${JSON.stringify(items)}`,
    ).toBeGreaterThan(0);
  }

  async function expectNoNeedlessWrap(page: import('@playwright/test').Page) {
    const { items, right } = await theEnd(page);
    expect(items.length).toBeGreaterThan(1);
    for (let i = 1; i < items.length; i++) {
      const [before, item] = [items[i - 1], items[i]];
      if (item.y < before.y + before.height - 1) continue;
      expect(
        before.x + before.width + SMALLEST_RAIL_GAP_SPACE_2_PX + item.width,
        `${item.id} wrapped under ${before.id}, but fitted beside it`,
      ).toBeGreaterThan(right);
    }
    return items;
  }

  test('on a phone, in every phase with More… and an action before it', async ({
    authenticatedPage: page,
  }) => {
    for (const width of [375, 390, 405, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const marketId of [openSeed.marketId, draftSeed.marketId, reviewSeed.marketId]) {
        await page.goto(marketScreenPath(marketId, 'attendance'));
        const items = await expectNoNeedlessWrap(page);
        const more = items[items.length - 1];
        const { right } = await theEnd(page);
        expect(
          Math.abs(more.x + more.width - right),
          `More… ends its row at ${width}`,
        ).toBeLessThanOrEqual(1);
        await expectMoreNotAlone(page, `at ${width}`);
      }
    }
  });

  test('between a phone and a desk, More… beside an address', async ({
    authenticatedPage: page,
  }) => {
    for (const width of [680, 700, 720, 768, 780]) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto(marketScreenPath(doorSeed.marketId, 'attendance'));
      await expectNoNeedlessWrap(page);
      await expectMoreNotAlone(page, `at ${width}`);
    }
  });

  test('at a desk, both addresses and More… on one row', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(marketScreenPath(doorSeed.marketId, 'attendance'));
    const items = await expectNoNeedlessWrap(page);
    const bottom = Math.min(...items.map((i) => i.y + i.height));
    for (const item of items) expect(item.y, JSON.stringify(items)).toBeLessThan(bottom);
  });
});
