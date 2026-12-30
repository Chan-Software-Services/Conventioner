import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER } from './fixtures';
import { PublicMapPage } from './pages/PublicMapPage';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedMarketDayMap, type SeededMarketDayMap } from './helpers/seedMarketDayMap';

test.describe.configure({ mode: 'serial' });

let seeded: SeededMarketDayMap;

test.beforeAll(async ({ request }) => {
  seeded = await seedMarketDayMap(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    publicMap: true,
  });
});

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(seeded.seededAt);
});

const [PHONE, DESK] = PHONE_AND_DESK;

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => (await locator.boundingBox())!;
const bottom = (box: Box) => box.y + box.height;

const drawnAt = (locator: Locator, x: number, y: number) =>
  locator.evaluate(
    (el, [px, py]) => {
      const hit = document.elementFromPoint(px!, py!);
      return !!hit && el.contains(hit);
    },
    [x, y],
  );

async function expectAtThePanelsTop(page: Page, map: PublicMapPage) {
  const panel = await boxOf(map.vendorsPanel);
  const scroller = await boxOf(map.cardScroller);
  expect(scroller.x, "the card starts at the panel's start").toBeCloseTo(panel.x, 0);
  expect(scroller.width, "the card is the panel's width").toBeCloseTo(panel.width, 0);
  expect(scroller.y, "the card starts at the panel's top").toBeCloseTo(panel.y, 0);
  expect(bottom(scroller), 'the card ends inside the panel').toBeLessThanOrEqual(
    bottom(panel) + 0.5,
  );
  await expect(map.bubble).toHaveCount(0);

  const hall = await boxOf(map.hall);
  const { width, height } = page.viewportSize()!;
  expect(hall.x).toBeGreaterThanOrEqual(0);
  expect(hall.y).toBeGreaterThanOrEqual(0);
  expect(hall.x + hall.width).toBeLessThanOrEqual(width);
  expect(bottom(hall), 'the hall ends in the window').toBeLessThanOrEqual(height);
  expect(scroller.y, 'the card covers none of the hall').toBeGreaterThanOrEqual(bottom(hall));
  for (const [x, y] of [
    [hall.x + 4, hall.y + 4],
    [hall.x + hall.width - 4, hall.y + 4],
    [hall.x + hall.width / 2, hall.y + hall.height / 2],
    [hall.x + 4, bottom(hall) - 4],
    [hall.x + hall.width - 4, bottom(hall) - 4],
  ] as const)
    expect(await drawnAt(map.hall, x, y), `the hall is drawn at ${x}, ${y}`).toBe(true);
}

async function expectFocusInSight(page: Page, what: string) {
  const seen = await page.evaluate(() => {
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || focused === document.body) return { name: 'nothing', hidden: ['no focus'] };
    const box = focused.getBoundingClientRect();
    const middleX = box.left + box.width / 2;
    const middleY = box.top + box.height / 2;
    const end = Math.min(box.height / 2, box.width / 2);
    const points: [number, number][] = [
      [middleX, box.top + 2],
      [middleX, box.bottom - 2],
      [box.left + end, middleY],
      [box.right - end, middleY],
      [middleX, middleY],
    ];
    const hidden = points
      .filter(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return !hit || !(hit === focused || focused.contains(hit));
      })
      .map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
    const name = focused.getAttribute('data-testid') ?? focused.tagName;
    return { name, hidden };
  });
  expect(seen.hidden, `${what}: ${seen.name} is wholly in sight`).toEqual([]);
}

async function winningMinHeight(page: Page, selector: string): Promise<string | undefined> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { matchedCSSRules = [] } = await cdp.send('CSS.getMatchedStylesForNode', { nodeId });
    const declared = matchedCSSRules.flatMap((match) =>
      match.rule.style.cssProperties
        .filter((p) => p.name === 'min-height' && !p.disabled && p.parsedOk !== false)
        .map((p) => p.value),
    );
    return declared.at(-1);
  } finally {
    await cdp.detach();
  }
}

test.describe(`the card at the vendor panel's top ${PHONE.name}`, () => {
  test.use(PHONE.use);
  const { press } = inTheWindow(PHONE);

  test("a tap opens the card over the panel's top, and Close brings the list back whole", async ({
    page,
    expectAccessible,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await expect(map.vendors.first()).toBeVisible();
    const rows = await map.vendors.count();
    const firstRow = await boxOf(map.vendors.first());

    await press(map.table('Aisle A 1'));
    await expect(map.cardCode).toHaveText('Aisle A 1');
    await expect(map.cardNames).toHaveText(['Ember Ceramics']);
    await expect(map.cardScroller.getByTestId('public-map-card')).toHaveCount(1);
    await expectAtThePanelsTop(page, map);
    await expect(map.vendors).toHaveCount(rows);
    expect((await boxOf(map.vendors.first())).y).toBeCloseTo(firstRow.y, 0);
    await expectAccessible('the public map, the phone card open');

    await press(map.cardClose);
    await expect(map.card).toHaveCount(0);
    await expect(map.cardScroller).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]table=/);
    const first = await boxOf(map.vendors.first());
    expect(await drawnAt(map.vendors.first(), first.x + 8, first.y + first.height / 2)).toBe(true);
    const field = await boxOf(map.searchInput);
    expect(await drawnAt(map.searchInput, field.x + 8, field.y + field.height / 2)).toBe(true);
  });

  test('the list shows below a short card, and a row there opens its vendor', async ({ page }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await press(map.table('Aisle A 4'));
    await expect(map.cardCode).toHaveText('Aisle A 4');
    await expectAtThePanelsTop(page, map);

    const cardEnd = bottom(await boxOf(map.cardScroller));
    const panelEnd = bottom(await boxOf(map.vendorsPanel));
    let below: Locator | null = null;
    for (const row of await map.vendors.all()) {
      const box = await boxOf(row);
      const middle = box.y + box.height / 2;
      if (middle > cardEnd + 2 && middle < panelEnd - 2) {
        below = row;
        expect(await drawnAt(row, box.x + 8, middle), 'the row below the card is drawn').toBe(true);
        break;
      }
    }
    expect(below, 'a row shows below the card').not.toBeNull();
    const code = (await below!.getByTestId('public-map-vendor-code').innerText()).trim();
    expect(code).not.toBe('Aisle A 4');
    await press(below!);
    await expect(map.cardCode).toHaveText(code);
    await expectAtThePanelsTop(page, map);
  });

  test('Tab out of the open card reaches the search field in sight, the card closed', async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await press(map.table('Aisle A 1'));
    await expect(map.cardInstagrams).toHaveCount(1);
    await map.cardInstagrams.first().focus();
    await page.keyboard.press('Tab');
    await expect(map.searchInput).toBeFocused();
    await expect(map.card).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]table=/);
    await expectFocusInSight(page, 'the search field after Tab');
  });

  test('a row opened by Enter keeps the focus in sight, and so does each Tab after it', async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    const rows = await map.vendors.count();
    expect(rows).toBeGreaterThan(2);
    for (let row = 0; row < rows; row++) {
      await expect(map.card).toHaveCount(0);
      await map.vendors.nth(row).focus();
      await page.keyboard.press('Enter');
      await expect(map.card).toHaveCount(1);
      await page.waitForTimeout(100);
      await expectFocusInSight(page, `Enter on row ${row + 1}`);
      await page.keyboard.press('Escape');
    }
    await map.vendors.nth(rows - 1).focus();
    await page.keyboard.press('Enter');
    await expect(map.card).toHaveCount(1);
    for (let stop = 1; stop <= 4; stop++) {
      await page.keyboard.press('Shift+Tab');
      await page.waitForTimeout(100);
      await expectFocusInSight(page, `Shift+Tab ${stop} from the last row`);
    }
  });

  test('Escape shuts the card', async ({ page }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug, { table: 'north-table-1' });
    await expect(map.cardScroller).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(map.card).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]table=/);
  });

  test("the card's Close and links, the selects, the zoom and the rows are 44px tall", async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug, { table: 'north-table-1' });
    await expect(map.cardWebsites).toHaveCount(1);
    const targets: [string, Locator][] = [
      ['Close', map.cardClose],
      ['the website', map.cardWebsites.first()],
      ['the Instagram', map.cardInstagrams.first()],
      ['the day select', map.daySelect],
      ['the hall select', map.locationSelect],
      ['Zoom out', page.getByTestId('day-map-zoom-out')],
      ['Zoom in', map.zoomIn],
      ['Fit', page.getByTestId('day-map-fit')],
    ];
    for (const [what, target] of targets)
      expect((await boxOf(target)).height, `${what} is 44px tall`).toBeGreaterThanOrEqual(44);
    for (const row of await map.vendors.all())
      expect((await boxOf(row)).height, 'a vendor row is 44px tall').toBeGreaterThanOrEqual(44);
  });

  test("the page and the shell take the window's dynamic height while the page fills it", async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await expect(page.locator('html')).toHaveClass(/\bfills-the-window\b/);
    expect(await winningMinHeight(page, 'body')).toBe('100dvh');
    expect(await winningMinHeight(page, '.app-container')).toBe('100dvh');

    await page.evaluate(() => document.documentElement.classList.remove('fills-the-window'));
    expect(await winningMinHeight(page, 'body')).toBe('100vh');
    expect(await winningMinHeight(page, '.app-container')).toBe('100vh');
  });
});

const SMALL_PHONE = { ...PHONE.use, viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 };

test.describe("the card at the vendor panel's top on a small phone", () => {
  test.use(SMALL_PHONE);

  test("a card taller than the panel scrolls in its own box, inside the panel's height", async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug, { table: 'north-table-3', half: 'middle' });
    await expect(map.cardHalves).toHaveCount(2);
    await expectAtThePanelsTop(page, map);
    const scroller = map.cardScroller;
    const lastLink = map.cardWebsites.last();
    expect(
      bottom(await boxOf(lastLink)),
      "the card's last link starts cut off at the box's foot",
    ).toBeGreaterThan(bottom(await boxOf(scroller)));
    const hallBefore = await boxOf(map.hall);
    await lastLink.scrollIntoViewIfNeeded();
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const link = await boxOf(lastLink);
    expect(bottom(link)).toBeLessThanOrEqual(bottom(await boxOf(scroller)) + 0.5);
    expect(await boxOf(map.hall)).toEqual(hallBefore);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      ),
    ).toBe(0);
  });
});

test.describe(`the card ${DESK.name}`, () => {
  test.use(DESK.use);

  test('is the speech bubble in the hall, never in the panel', async ({ page }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await map.table('Aisle A 1').click();
    await expect(map.bubble.getByTestId('public-map-card')).toHaveCount(1);
    await expect(map.card).toHaveCount(1);
    await expect(map.cardScroller).toHaveCount(0);
    await expect(map.vendorsPanel.getByTestId('public-map-card')).toHaveCount(0);
  });

  test('a search pick, then the window narrowed past 1000px: the card at the panel top, the focus in sight', async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await map.searchInput.fill('Ember');
    await map.searchOptions.first().click();
    await expect(map.bubble.getByTestId('public-map-card')).toHaveCount(1);
    await expect(map.searchInput).toBeFocused();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(map.cardScroller.getByTestId('public-map-card')).toHaveCount(1);
    await expect(map.bubble).toHaveCount(0);
    await page.waitForTimeout(100);
    await expectFocusInSight(page, 'the focus once the window narrowed');
  });

  test("the focus in the card follows it from the bubble to the panel's top and back", async ({
    page,
  }) => {
    const map = new PublicMapPage(page);
    await map.goto(seeded.slug);
    await map.table('Aisle A 1').click();
    await map.cardInstagrams.focus();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(map.cardScroller.getByTestId('public-map-card')).toHaveCount(1);
    await expect(map.cardScroller.getByTestId('public-map-card-instagram')).toBeFocused();
    await expectFocusInSight(page, 'the Instagram link at the panel top');

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(map.bubble.getByTestId('public-map-card')).toHaveCount(1);
    await expect(map.bubble.getByTestId('public-map-card-instagram')).toBeFocused();
  });
});
