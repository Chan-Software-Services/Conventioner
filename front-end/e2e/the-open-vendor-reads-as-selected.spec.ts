import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { settle } from './helpers/settle';
import { VendorsPage } from './pages/VendorsPage';
import type { Locator } from '@playwright/test';

/**
 * The vendor whose details are open reads as selected (E38 follow-up to F01): its row takes the
 * design language's selected look, the on toggle's beige ground inside a grey edge, its black words
 * no bolder. A row focused by the keyboard draws the grey focus border on its white ground instead,
 * so the two states never read alike.
 */

/** As the browser computes `--on-fill`, `--mark`, `--mm-black`, `--mm-text-muted-on-beige`. */
const SELECTED_GROUND = 'rgb(233, 230, 225)';
const GREY = 'rgb(119, 116, 116)';
const BLACK = 'rgb(39, 35, 35)';
const MUTED_ON_BEIGE = 'rgba(39, 35, 35, 0.7)';
const WHITE = 'rgb(255, 255, 255)';
const FOCUS_BORDER = 'solid 2px';

/** The look of a row, as the browser paints it. */
function lookOf(row: Locator) {
  return row.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      ground: s.backgroundColor,
      border: s.borderTopColor,
      words: s.color,
      weight: s.fontWeight,
      outline: s.outlineStyle === 'none' ? 'none' : `${s.outlineStyle} ${s.outlineWidth}`,
    };
  });
}

for (const size of [
  { name: 'a desk', width: 1440, height: 900 },
  { name: 'a phone', width: 390, height: 844 },
]) {
  test(`on ${size.name}, the open vendor's row reads as selected and a focused one draws the grey border`, async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.setViewportSize({ width: size.width, height: size.height });

    const vendors = new VendorsPage(page);
    await vendors.goto(seed.marketId);
    const rows = vendors.vendorListItems;
    await expect(rows).toHaveCount(2, { timeout: 15000 });

    // Tab to the first row, as a keyboard user does: `:focus-visible` is what the keyboard gets.
    const first = rows.first();
    for (let press = 0; press < 60; press++) {
      await page.keyboard.press('Tab');
      if (await first.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(first).toBeFocused();
    await settle(page);
    const focused = await lookOf(first);
    expect(focused.outline).toBe(FOCUS_BORDER);
    expect(focused.ground).toBe(WHITE);
    await expect(first).toHaveCSS('outline-color', GREY);

    // Open it: the row behind the drawer is the selected one, and no other row is.
    await page.keyboard.press('Enter');
    await expect(vendors.detailCloseButton).toBeVisible();
    await settle(page);
    const open = await lookOf(first);
    expect(open.outline).toBe('none');
    expect(open.ground).toBe(SELECTED_GROUND);
    expect(open.border).toBe(GREY);
    expect(open.words).toBe(BLACK);
    expect(open.weight).toBe(focused.weight);
    await expect(first.locator('[data-testid="vendor-identity-email"]')).toHaveCSS(
      'color',
      MUTED_ON_BEIGE,
    );
    expect((await lookOf(rows.nth(1))).ground).toBe(WHITE);

    // Closed, focus comes back to the row, which is focused and no longer open.
    await page.keyboard.press('Escape');
    await expect(vendors.detailCloseButton).toBeHidden();
    await expect(first).toBeFocused();
    await settle(page);
    const back = await lookOf(first);
    expect(back.outline).toBe(FOCUS_BORDER);
    expect(back.ground).toBe(WHITE);
  });
}
