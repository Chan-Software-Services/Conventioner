import type { CDPSession, Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import { LoginPage } from './pages/LoginPage';
import { grantMarketRole } from './helpers/grantMarketRole';
import { PHONE_AND_DESK, inTheWindow } from './helpers/phoneWindow';
import {
  seedLayout,
  UPPER_HALL_TABLES,
  UPPER_HALL_ZONES,
  type SeededLayout,
} from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';

const PHONE = PHONE_AND_DESK[0];
const HALL_MM = { width: 30_000, height: 22_500 };
const SILVER_5: [number, number] = [10_000 + 4 * 1830, 11_000];
const VIEWER = { email: 'e2e-layout-phone-viewer@example.com', password: 'e2epassword123' };

const aLaidOutMarket = (
  request: Parameters<typeof seedLayout>[0],
  hallNames?: { upper: string; lower: string },
) =>
  seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables: UPPER_HALL_TABLES,
    zones: UPPER_HALL_ZONES,
    hallNames,
  });

const theLocationSwitch = (ground: Locator) =>
  ground.evaluate(async (tray) => {
    await document.fonts.ready;
    const drawn = (element: Element) => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      const radius = Math.min(
        parseFloat(getComputedStyle(element).borderRadius),
        width / 2,
        height / 2,
      );
      return { left, right, top, bottom, radius };
    };
    const style = getComputedStyle(tray);
    return {
      ground: {
        ...drawn(tray),
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
      },
      links: [...tray.querySelectorAll('a')].map((link) => {
        const words = document.createRange();
        words.selectNodeContents(link);
        return {
          ...drawn(link),
          name: link.textContent!.trim(),
          lines: [...words.getClientRects()].map(({ left, right }) => ({ left, right })),
        };
      }),
    };
  });

type RoundedBox = Pick<
  Awaited<ReturnType<typeof theLocationSwitch>>['ground'],
  'left' | 'right' | 'top' | 'bottom' | 'radius'
>;

function cornerArcMiddles(box: RoundedBox) {
  const inset = box.radius * (1 - Math.SQRT1_2);
  return [box.left + inset, box.right - inset].flatMap((x) =>
    [box.top + inset, box.bottom - inset].map((y) => ({ x, y })),
  );
}

function distancePastTheEdge(box: RoundedBox, point: { x: number; y: number }) {
  const { left, right, top, bottom, radius } = box;
  const x = Math.min(Math.max(point.x, left + radius), right - radius);
  const y = Math.min(Math.max(point.y, top + radius), bottom - radius);
  return Math.hypot(point.x - x, point.y - y) - radius;
}

async function openTheLayout(page: Page, seeded: SeededLayout): Promise<LayoutPage> {
  const layout = new LayoutPage(page);
  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.tables).toHaveCount(UPPER_HALL_TABLES.length);
  await expect(layout.mapImage).toHaveAttribute('href', /^blob:/);
  return layout;
}

const touch = (x: number, y: number) => ({ x: Math.round(x), y: Math.round(y) });

async function dragByFinger(
  cdp: CDPSession,
  from: { x: number; y: number },
  by: { x: number; y: number },
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [touch(from.x, from.y)],
  });
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [touch(from.x + (by.x * step) / 10, from.y + (by.y * step) / 10)],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.describe('A layout on a phone', () => {
  test.use(PHONE.use);
  const phone = inTheWindow(PHONE);

  let seeded: SeededLayout;
  test.beforeEach(async ({ request }) => {
    seeded = await aLaidOutMarket(request);
  });

  test('fits the phone and reads only: the whole hall in the column, no tool, every target a thumb’s', async ({
    authenticatedPage: page,
  }) => {
    const layout = await openTheLayout(page, seeded);

    await phone.expectFits(page, 'The layout page');
    const box = (await layout.map.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 16);
    expect(box.width / box.height).toBeCloseTo(HALL_MM.width / HALL_MM.height, 1);
    const view = await layout.view();
    expect(view.width).toBeCloseTo(HALL_MM.width, 0);
    expect(view.height).toBeCloseTo(HALL_MM.height, 0);
    await phone.expectInside(page.getByTestId('phase-rail-current'), "The rail's phase");

    await expect(layout.toolbar).toHaveCount(0);
    await expect(layout.editor).toHaveCount(0);
    await expect(layout.selection).toHaveCount(0);
    await expect(layout.typesCard).toHaveCount(0);
    await expect(layout.zonesCard).toHaveCount(0);
    await expect(layout.saveState).toHaveCount(0);
    await expect(page.getByTestId('layout-panel-floorplan')).toHaveCount(0);
    await expect(layout.sections).toBeVisible();
    await expect(layout.tableReadEmpty).toHaveText('Tap a table to read it.');
    await expect(layout.phoneHint).toHaveText(
      'Pinch to zoom, drag to look around, tap a table to read it. The layout is edited at a desk.',
    );

    const small = await layout.root.evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>('a[href],button,summary,input,select,[role=button]')]
        .filter((el) => !el.closest('svg') && el.getClientRects().length)
        .map((el) => ({
          what: el.textContent?.trim() || el.outerHTML.slice(0, 60),
          box: el.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ what, box }) => `${what}: ${Math.round(box.width)}x${Math.round(box.height)}`),
    );
    expect(small).toEqual([]);
  });

  test('a pinch zooms the map, not the page; a drag looks round it; a tap reads a table', async ({
    authenticatedPage: page,
  }) => {
    const layout = await openTheLayout(page, seeded);
    const cdp = await page.context().newCDPSession(page);
    const box = (await layout.map.boundingBox())!;

    await cdp.send('Input.synthesizePinchGesture', {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
      scaleFactor: 2.5,
      relativeSpeed: 400,
      gestureSourceType: 'touch',
    });
    await expect.poll(async () => (await layout.view()).width).toBeLessThan(HALL_MM.width / 2);
    const zoomed = await layout.view();
    expect(zoomed.x + zoomed.width / 2).toBeCloseTo(HALL_MM.width / 2, -3);
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
    await phone.expectFits(page, 'The pinched page');
    const scrolled = await page.evaluate(() => window.scrollY);

    const mmPerPx = zoomed.width / box.width;
    await dragByFinger(
      cdp,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      { x: -80, y: 0 },
    );
    await expect.poll(async () => (await layout.view()).x).toBeCloseTo(zoomed.x + 80 * mmPerPx, -1);
    expect((await layout.view()).width).toBeCloseTo(zoomed.width, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    await expect(layout.tableReadEmpty).toBeVisible();

    const at = await layout.onScreen(SILVER_5);
    await page.touchscreen.tap(at.x, at.y);
    await expect(layout.tableReadTitle).toHaveText('Silver aisle 5');
    await expect(layout.tableReadFacts).toHaveText('Silver tier · Standard 6 ft (183 x 76 cm)');
    const mark = layout.map.getByTestId('layout-map-read');
    await expect(mark).toHaveCount(1);
    const marked = (await mark.boundingBox())!;
    expect(marked.x + marked.width / 2).toBeCloseTo(at.x, 0);
    expect(marked.y + marked.height / 2).toBeCloseTo(at.y, 0);
    const card = (await layout.tableRead.boundingBox())!;
    expect(card.y).toBeGreaterThan(box.y + box.height);
  });

  test('a tap on the whole hall reads the table it falls on, or just beside', async ({
    authenticatedPage: page,
  }) => {
    const layout = await openTheLayout(page, seeded);

    const gold1 = await layout.onScreen([1200, 4500]);
    await page.touchscreen.tap(gold1.x + 380 * gold1.scale + 8, gold1.y);
    await expect(layout.tableReadTitle).toHaveText('Gold row 1');
    await expect(layout.tableReadFacts).toHaveText('Gold tier · Standard 6 ft (183 x 76 cm)');

    const loose = await layout.onScreen([24_000, 18_000]);
    await page.touchscreen.tap(loose.x, loose.y);
    await expect(layout.tableReadTitle).toHaveText('Table in no section');
    await expect(layout.tableReadFacts).toHaveText('Standard 6 ft (183 x 76 cm)');
  });
});

test.describe('A location switch of two rows', () => {
  test.use(PHONE.use);

  test('stays inside its ground, each link filling its row and each line of a name centred', async ({
    authenticatedPage: page,
    request,
  }) => {
    const viewport = { width: 320, height: 844 };
    await page.setViewportSize(viewport);
    const seeded = await aLaidOutMarket(request, {
      upper: 'Example Pavilion beside the Long Fixture Promenade',
      lower: 'Annex',
    });
    const layout = await openTheLayout(page, seeded);

    const { ground, links } = await theLocationSwitch(layout.locations);
    expect(links.map((link) => link.name)).toEqual([seeded.upper.name, seeded.lower.name]);
    expect(links[1].top, 'the second link is on a row of its own').toBeGreaterThanOrEqual(
      links[0].bottom,
    );
    expect(links.map((link) => link.lines.length)).toEqual([2, 1]);

    expect(ground.radius, 'the ground is rounded').toBeGreaterThan(0);
    for (const link of links) {
      expect(link.radius, `${link.name} is rounded`).toBeGreaterThan(0);
      for (const point of cornerArcMiddles(link)) {
        expect(
          distancePastTheEdge(ground, point),
          `${link.name}: its corner stays inside the ground`,
        ).toBeLessThanOrEqual(0.01);
      }
      expect(
        Math.abs(link.left - (ground.left + ground.paddingLeft)),
        `${link.name} starts at its row's start`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(link.right - (ground.right - ground.paddingRight)),
        `${link.name} ends at its row's end`,
      ).toBeLessThanOrEqual(1);
      for (const line of link.lines) {
        expect(
          Math.abs((line.left + line.right) / 2 - (link.left + link.right) / 2),
          `${link.name}: each line is centred`,
        ).toBeLessThanOrEqual(1);
      }
    }
    await inTheWindow({ phone: true, use: { viewport } }).expectFits(page, 'The layout page');
  });
});

test.describe('A layout read at a desk', () => {
  test('a Viewer reads the table focused, then the one pressed', async ({ page, request }) => {
    ensureVerifiedUser(VIEWER.email, VIEWER.password);
    const seeded = await aLaidOutMarket(request);
    await grantMarketRole(request, seeded.marketId, VIEWER, 'viewer');
    const login = new LoginPage(page);
    await login.login(VIEWER.email, VIEWER.password);
    await login.waitForMarkets();

    const layout = await openTheLayout(page, seeded);
    await expect(page.getByTestId('market-read-only')).toBeVisible();
    await expect(layout.toolbar).toHaveCount(0);
    await expect(layout.tableReadEmpty).toHaveText(
      'Press a table, or move to it with the arrow keys, to read it.',
    );

    await layout.backToSetup.focus();
    await page.keyboard.press('Tab');
    await expect(layout.table('Gold row 1, Standard 6 ft')).toBeFocused();
    await expect(layout.tableReadTitle).toHaveText('Gold row 1');
    await page.keyboard.press('ArrowDown');
    await expect(layout.table('Gold row 2, Standard 6 ft')).toBeFocused();
    await expect(layout.tableReadTitle).toHaveText('Gold row 2');
    await expect(layout.tableReadFacts).toHaveText('Gold tier · Standard 6 ft (183 x 76 cm)');

    await layout.clickAt(SILVER_5);
    await expect(layout.tableReadTitle).toHaveText('Silver aisle 5');
    await expect(layout.tableReadFacts).toHaveText('Silver tier · Standard 6 ft (183 x 76 cm)');
  });
});
