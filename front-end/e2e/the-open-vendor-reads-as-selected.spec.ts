import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { settle } from './helpers/settle';
import { VendorsPage } from './pages/VendorsPage';
import type { Locator } from '@playwright/test';

const ON_FILL_AS_COMPUTED = 'rgb(233, 230, 225)';
const MARK_AS_COMPUTED = 'rgb(119, 116, 116)';
const MM_BLACK_AS_COMPUTED = 'rgb(39, 35, 35)';
const MM_TEXT_MUTED_ON_BEIGE_AS_COMPUTED = 'rgba(39, 35, 35, 0.7)';
const WHITE = 'rgb(255, 255, 255)';
const FOCUS_BORDER = 'solid 2px';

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
    await expect(first).toHaveCSS('outline-color', MARK_AS_COMPUTED);

    await page.keyboard.press('Enter');
    await expect(vendors.detailCloseButton).toBeVisible();
    await settle(page);
    const open = await lookOf(first);
    expect(open.outline).toBe('none');
    expect(open.ground).toBe(ON_FILL_AS_COMPUTED);
    expect(open.border).toBe(MARK_AS_COMPUTED);
    expect(open.words).toBe(MM_BLACK_AS_COMPUTED);
    expect(open.weight).toBe(focused.weight);
    await expect(first.locator('[data-testid="vendor-identity-email"]')).toHaveCSS(
      'color',
      MM_TEXT_MUTED_ON_BEIGE_AS_COMPUTED,
    );
    expect((await lookOf(rows.nth(1))).ground).toBe(WHITE);

    await page.keyboard.press('Escape');
    await expect(vendors.detailCloseButton).toBeHidden();
    await expect(first).toBeFocused();
    await settle(page);
    const back = await lookOf(first);
    expect(back.outline).toBe(FOCUS_BORDER);
    expect(back.ground).toBe(WHITE);
  });
}
