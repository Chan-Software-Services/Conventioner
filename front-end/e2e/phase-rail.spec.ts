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

/** A plan with a date, so the essential questions have something to ask. */
// Complete, so the form market may leave draft (E31/F01/S01).
const PLAN = completePlan();

/**
 * The phase rail (E10/F01).
 *
 * The strip it replaces floated above the card, labelled "Current Phase:" in white on a white
 * page. The rail is a band below the market header, on every market screen, and it is where the
 * market's vendor page address is stated, with Copy.
 */
test.describe('The phase rail', () => {
  let seed: AssignedSeedResult;

  test.beforeAll(async ({ request }) => {
    // A long name, so a later test can measure the rail with a long address. Given at creation:
    // a market can only be renamed while it is a draft (E21/F03/S04). Unique per run, because a
    // public address belongs to one market (E21/F03/S03).
    seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      name: `Example Holiday Makers Fair December ${Date.now()}`,
    });
  });

  /**
   * A CSV market of the calling test's own, its results out and in its market days. A test of this
   * describe that reads results it did not publish itself seeds them here rather than read what an
   * earlier test did to `seed`: a retry runs in a new worker, whose `beforeAll` seeds that market
   * with nothing published. The seed signs in on `page.request`, which ends the sign-in the page
   * held, so call this before the test opens a page: a read the page still had out would answer 401
   * and take it to sign in.
   */
  async function seedPublishedMarket(page: import('@playwright/test').Page) {
    return seedPublishedMarketWithAssignments(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
      // A long name, so the rail's addresses are long ones.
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
    // Container overflow does not detect this: the step boxes shrink below their labels, so the
    // labels paint over each other while the row still fits.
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
      // `Array.from`, not a spread: this runs inside the page under the e2e tsconfig, where a
      // `NodeListOf<Element>` is not iterable.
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
    // Vendors check in on the vendor page, with the door code: the check-in page is gone.
    await expect(page.getByTestId('phase-rail-checkin')).toHaveCount(0);

    // The market page first, for the public, then the vendor page, for its vendors (T469).
    await expect(page.getByTestId('phase-rail-vendor-page')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.url-chip')).toHaveCount(2);
    expect(
      await page
        .locator('.url-chip')
        .evaluateAll((chips) => chips.map((chip) => chip.getAttribute('data-testid'))),
    ).toEqual(['phase-rail-market-page', 'phase-rail-vendor-page']);

    const urls: Record<string, string> = {};
    for (const [testId, label, path] of [
      ['phase-rail-market-page', 'Market page', marketPagePath(published.marketSlug)],
      ['phase-rail-vendor-page', 'Vendor page', vendorPagePath(published.marketSlug)],
    ] as const) {
      const chip = page.getByTestId(testId);
      await expect(chip).toContainText(label);
      // The whole address is the link; what it shows is shortened to fit the rail (bug 11).
      const link = page.getByTestId(`${testId}-link`);
      const url = (await link.getAttribute('href')) ?? '';
      expect(new URL(url).pathname).toBe(path);
      await expect(link).toHaveAttribute('title', url);

      await page.getByTestId(`${testId}-copy`).click();
      await expect(page.getByTestId(`${testId}-copy`)).toHaveText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      urls[testId] = url;
    }

    // And each is the page publishing actually put on the air: the market page, whose map is
    // off, says so, and the vendor page names the market.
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
    // Both markets are seeded before the test opens a page, since each seed signs in on
    // `page.request`.
    const csvMarket = await seedPublishedMarket(page);
    // A market taking applications by form carries the chips from its first phase after draft.
    // Intake mode is chosen while a market is a draft and fixed after, so this is another market.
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

    // The CSV market takes its vendors by import and has published its results, so its pages
    // answer and the chips point at them (ADR 0022, T469). Before its results it shows none
    // (`a-google-form-markets-vendor-page.spec.ts`).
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

    // The form market, from applications.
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
    // This market was published and ran its market days, and its phase history says so, so
    // nothing is struck through (E26/F06/S03). Strikethrough is only ever reinforcement for the
    // words; `market-remembers-phases.spec.ts` covers a market that stopped short.
    await expect(frozen).toContainText('It was published and ran its market days.');
    await expect(page.locator('[data-phase="market_days"]')).toHaveAttribute('data-state', 'done');
    await expect(page.locator('.rail-button--forward')).toHaveCount(0);
  });
});

/**
 * The rail on a phone (T142): only the bar pins there, so the rail stands at the top of the page,
 * and More… and the next step have to read in the room a phone has. A market's two addresses are
 * rows of More…, not chips: they took a row each under the spine, so the door's list started 64px
 * lower, and before that the rail ran to 409px of 844.
 */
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

    // The first thing after the frame in the card: the door itself, on first paint. It starts at
    // 261px here, and started at 325px with the two chips on the rail.
    const door = page.locator('[data-testid="market-frame"] + *');
    expect((await box(door)).y).toBeLessThanOrEqual(290);
  });

  test('has no address chip on the rail', async ({ authenticatedPage: page }) => {
    await page.goto(marketScreenPath(seed.marketId, 'attendance'));
    await expect(page.getByTestId('phase-rail-menu-button')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.url-chip')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-market-page')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-vendor-page')).toHaveCount(0);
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
      // A phone can show only a fragment of the address, so it shows none: the link carries it.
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
      await expect(copy).toHaveText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(href);
    }
  });

  test('walks the addresses by the arrow keys, and Escape closes the menu', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(seed.marketId, 'attendance'));
    const more = page.getByTestId('phase-rail-menu-button');
    await more.click();
    await expect(page.getByTestId('phase-rail-market-page-link')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('phase-rail-market-page-copy')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('phase-rail-vendor-page-link')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('phase-rail-menu')).toHaveCount(0);
    await expect(more).toBeFocused();
  });

  test('stands the next step on its own line, a 44px target', async ({
    authenticatedPage: page,
  }) => {
    // On Tools the step leads to the door, so it is offered.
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

/**
 * The rail's end, its address chips (a desk's) then its actions, wraps an item onto a row of its own only when
 * it does not fit at the end of the row before (T142 review note 2). The actions wrapped as one
 * group, so on a phone More… stood alone under two buttons that had room beside the application
 * page, and at 1920 the two addresses stood one above the other with More… beside an empty band.
 */
test.describe("The rail's end wraps only when it must", () => {
  let doorSeed: { marketId: string };
  let openSeed: { marketId: string };
  let draftSeed: { marketId: string };
  let reviewSeed: { marketId: string };

  test.beforeAll(async ({ request }) => {
    // A long name, so the addresses are long, as a real market's are.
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
    // One still to decide, so the rail offers Finish deciding beside the move it waits on.
    seedApplication(openSeed.marketId);

    // Three actions before More…, on a row a phone cannot fit them on: a draft with no market
    // dates (Pick market dates, Open applications), and the CSV path's Review with one still to
    // decide (Finish deciding, Begin assignment).
    draftSeed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await savePlan(request, BACKEND_URL, TEST_USER.email, draftSeed.marketId, {
      ...PLAN,
      marketDates: [],
    });
    reviewSeed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    // Its response, there before the move, as an import's would be: Review waits for one.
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

  /** The end's items in reading order, each on the row it was given, with the row's right edge. */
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

  /** More… shares its row with another of the end's items. */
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
      // On the same row, the two stand side by side, whatever their heights.
      if (item.y < before.y + before.height - 1) continue;
      // At the rail's smallest gap, --space-2.
      expect(
        before.x + before.width + 8 + item.width,
        `${item.id} wrapped under ${before.id}, but fitted beside it`,
      ).toBeGreaterThan(right);
    }
    return items;
  }

  test('on a phone, in every phase with More… and an action before it', async ({
    authenticatedPage: page,
  }) => {
    // Phones from 375 to 430 wide, a classic scrollbar taking 15px of some: three actions fit no
    // row of them, and More… fell alone on the next.
    for (const width of [375, 390, 405, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const marketId of [openSeed.marketId, draftSeed.marketId, reviewSeed.marketId]) {
        await page.goto(marketScreenPath(marketId, 'attendance'));
        const items = await expectNoNeedlessWrap(page);
        // More… at the end of its row, where the rail's actions end, and never alone on it.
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
    // The places that fit a phone, the door among them, lift the desktop floor, so they reach these
    // widths too: both addresses filled the first row and More… stood alone on the second.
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
