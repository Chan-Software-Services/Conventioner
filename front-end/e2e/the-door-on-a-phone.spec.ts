import type { Locator } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { pinnedBottom, PINNED_MAX } from './helpers/layoutDetectors';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { MarketsPage } from './pages/MarketsPage';
import { TablesPage } from './pages/TablesPage';
import { calendarToday } from './helpers/vendorSignIn';

/**
 * The door's journey, on the phone in an organizer's hand and at a desk (T142, T82 re-check note 8).
 *
 * An organizer finds the market on `/markets`, opens the door, checks a vendor in, reads the
 * vendor's drawer tab by tab and taps "Change assignment". On a phone that action led to the
 * Assignments page's 1000px desk floor, so the dialog it opened was off screen. The door itself sat under a pinned frame that took half the window.
 */

const VENDOR = 'alice@example.com';
/** Enough vendors at the door that it scrolls, at a phone's height and a desk's. */
const VENDORS = [
  VENDOR,
  ...Array.from({ length: 19 }, (_, i) => `door-vendor-${i + 1}@example.com`),
];

/** px from the window's top to a box's top and bottom. */
async function edgesOf(locator: Locator): Promise<{ top: number; bottom: number }> {
  const box = await locator.boundingBox();
  expect(box, 'the box is drawn').not.toBeNull();
  return { top: Math.round(box!.y), bottom: Math.round(box!.y + box!.height) };
}

test.describe('the vendor drawer on a phone', () => {
  const phone = PHONE_AND_DESK.find((size) => size.phone)!;
  test.use(phone.use);

  test('a thumb scrolls it under its pinned head, and its shades come and go', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form', vendors: VENDORS },
    );
    const attendance = new AttendanceStatusPage(page);
    await attendance.goto(seed.marketId);
    await attendance.vendor(VENDOR).tap();
    const content = page.getByTestId('vendors-detail-content');
    await expect(page.getByTestId('vendors-detail-email')).toBeVisible();
    // Done sliding in, or the middle of it lies past the window's edge.
    await expect(page.getByTestId('vendors-detail-panel')).toBeInViewport({ ratio: 1 });
    // A phone held sideways, short enough that any tab runs past the window.
    await page.setViewportSize({ width: 390, height: 360 });
    const top = page.getByTestId('vendors-detail-content-shade-top');
    const bottom = page.getByTestId('vendors-detail-content-shade-bottom');
    await expect(bottom).toBeVisible();
    await expect(top).toHaveCount(0);

    // The drag a thumb makes, from the middle of the drawer.
    const box = (await content.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const drag = (yDistance: number) =>
      cdp.send('Input.synthesizeScrollGesture', {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        yDistance,
        speed: 4000,
      });

    await drag(-40);
    await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(top).toBeVisible();
    await expect(bottom).toBeVisible();

    // The head stays, and the shade starts at its foot rather than over its dark ground.
    await expect(page.getByTestId('vendors-detail-close')).toBeInViewport({ ratio: 1 });
    const head = (await page.getByTestId('vendors-detail-head').boundingBox())!;
    const shade = (await top.boundingBox())!;
    expect(Math.round(shade.y)).toBe(Math.round(head.y + head.height));

    await content.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect(bottom).toHaveCount(0);
    await expect(top).toBeVisible();

    await content.evaluate((el) => el.scrollTo({ top: 0 }));
    await expect(top).toHaveCount(0);
    await expect(bottom).toBeVisible();
  });
});

for (const size of PHONE_AND_DESK) {
  test.describe(size.name, () => {
    test.use(size.use);
    const width = size.use.viewport.width;

    const { expectFits, expectInside, press } = inTheWindow(size);

    test('from the markets list to a changed assignment', async ({
      authenticatedPage: page,
      request,
    }) => {
      // On its day, today: the door offers no check-in for a day that has not begun (T318).
      const seed = await seedPublishedMarketWithAssignments(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
        { intakeMode: 'form', vendors: VENDORS, marketDate: calendarToday() },
      );

      // The market, found on /markets.
      const markets = new MarketsPage(page);
      await markets.goto();
      await markets.narrowTo(seed.marketName);
      await expectFits(page, '/markets');

      // Its Manage market dialog opens inside the window, and closes back to the list.
      await press(markets.card(seed.marketName).getByTestId('market-card-manage-button'));
      const manage = page.getByTestId('manage-market-window');
      await expect(page.getByTestId('manage-market-add-user-button')).toBeVisible();
      await expectInside(manage, 'Manage market');
      await expectFits(page, '/markets, Manage market open');
      await press(page.getByTestId('manage-market-close-button'));
      await expect(manage).toBeHidden();

      await press(markets.card(seed.marketName).getByTestId('market-card-name'));

      // A market in market days opens on the door.
      const attendance = new AttendanceStatusPage(page);
      await page.waitForURL(/\/attendance$/);
      await expect(attendance.row(VENDOR)).toBeVisible({ timeout: 15000 });
      // On a desk the rail carries the addresses as chips; on a phone they are in More….
      await expect(
        page.getByTestId(size.phone ? 'phase-rail-menu-button' : 'phase-rail-vendor-page'),
      ).toBeVisible();
      await expectFits(page, 'the door');
      if (size.phone) {
        // The door has the screen, on first paint: the list starts within the top 290px of 844.
        const door = page.locator('[data-testid="market-frame"] + *');
        expect((await edgesOf(door)).top, 'the door starts within 290px').toBeLessThanOrEqual(290);
      }

      // Scrolled, the market bar stays under the app bar: alone on a phone, with the whole rail at a desk.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      const appBar = await edgesOf(page.locator('.app-container > header'));
      const bar = await edgesOf(page.getByTestId('market-bar'));
      const rail = await edgesOf(page.getByTestId('phase-rail'));
      const pinned = await page.evaluate(pinnedBottom);
      expect(bar.top, 'the market bar stays under the app bar').toBe(appBar.bottom);
      if (size.phone) {
        expect(rail.bottom, 'the rail went with the page').toBeLessThanOrEqual(bar.top);
        expect(pinned.bottom, `pinned to the bottom of ${pinned.el}`).toBe(bar.bottom);
        expect(pinned.bottom).toBeLessThanOrEqual(PINNED_MAX);
      } else {
        expect(rail.top, 'the rail stays under the bar').toBe(bar.bottom);
        expect(pinned.bottom, `pinned to the bottom of ${pinned.el}`).toBeGreaterThanOrEqual(
          rail.bottom,
        );
      }

      // A vendor checked in at the door.
      const checkIn = attendance.row(VENDOR).getByTestId('attendance-check-in');
      // The browser's tap highlight, a square light-blue box over the control, never paints over
      // the control's own shape: the app's pressed and focus states show the tap. A screenshot
      // cannot catch it, so its colour is read.
      expect(
        await checkIn.evaluate((el) =>
          getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color'),
        ),
        'no tap highlight',
      ).toBe('rgba(0, 0, 0, 0)');
      await press(checkIn);
      await expect(attendance.status(VENDOR)).not.toHaveText('Not checked in');

      // Their drawer, inside the window, each tab read.
      await press(attendance.vendor(VENDOR));
      const drawer = page.getByTestId('vendors-detail-panel');
      await expect(page.getByTestId('vendors-detail-email')).toBeVisible();
      // It slides in from the window's edge.
      await expect(drawer).toBeInViewport({ ratio: 1 });
      await expectInside(drawer, 'the drawer');
      const tabs = page.getByRole('tablist', { name: 'Vendor details', exact: true });
      for (const [tab, shown] of [
        ['Application', 'vendors-detail-update-info'],
        ['Assignments', 'vendors-detail-assignment-item'],
        ['Payment', 'payment-tab'],
        ['History', 'market-history'],
      ] as const) {
        await press(tabs.getByRole('tab', { name: tab }));
        await expect(page.getByRole('tabpanel').getByTestId(shown).first()).toBeVisible();
        const sideways = await drawer
          .getByTestId('vendors-detail-content')
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(sideways, `the ${tab} tab scrolls sideways`).toBe(0);
        if (!size.phone) continue;
        // Each action on a phone is a target a thumb can hit, standing in the drawer.
        for (const action of await drawer.locator('button:visible, a:visible').all()) {
          const box = (await action.boundingBox())!;
          const name = `"${(await action.innerText()).trim()}" on the ${tab} tab`;
          expect(box.height, `${name} is a 44px target`).toBeGreaterThanOrEqual(44);
          expect(box.x + box.width, `${name} ends inside the window`).toBeLessThanOrEqual(width);
        }
      }

      // "Change assignment" lands on the Assignments page, which keeps the window's width.
      await press(tabs.getByRole('tab', { name: 'Assignments' }));
      await press(page.getByTestId('vendor-date-card-place-link').first());
      await page.waitForURL(/\/assignments\?/);
      await expect(drawer).not.toBeInViewport();
      const tables = new TablesPage(page);
      await expect(tables.tableRows).toHaveCount(1);
      const seat = tables.tableRows.first().getByTestId('tables-seat-occupied');
      await expect(seat).toHaveAttribute('data-vendor-email', VENDOR);
      await expectFits(page, 'the Assignments page');

      // And the dialog for their seat opens inside the window.
      await press(seat.getByTestId('tables-seat-change'));
      await expect(tables.dialog).toBeVisible();
      await expectInside(tables.dialog, 'the change-placement dialog');
      await expectFits(page, 'the Assignments page, its dialog open');
    });
  });
}
