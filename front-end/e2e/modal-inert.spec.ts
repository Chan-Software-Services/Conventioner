import { test, expect, TEST_USER, BACKEND_URL, NewMarketPage } from './fixtures';
import { ensureTestOrg } from './helpers/seeds';
import type { Page } from '@playwright/test';

async function inertRegions(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[inert]')).map(
      (el) => el.getAttribute('data-testid') ?? el.className.toString().split(' ')[0] ?? el.tagName,
    ),
  );
}

async function canFocus(page: Page, testId: string): Promise<boolean> {
  return page.evaluate(async (id) => {
    const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    if (!el) return false;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    el.focus();
    return document.activeElement === el;
  }, testId);
}

test.describe('A modal holds the page out of the keyboard, not just the mouse', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('the new-market overlay, whose root is always in the DOM', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    await expect(page.getByTestId('markets-create-button')).toBeVisible({ timeout: 10000 });

    expect(await inertRegions(page)).toEqual([]);
    expect(await canFocus(page, 'markets-create-button')).toBe(true);

    await page.getByTestId('markets-create-button').click();
    const overlay = new NewMarketPage(page);
    await expect(overlay.nameInput).toBeVisible({ timeout: 5000 });

    expect(await inertRegions(page)).not.toEqual([]);
    expect(await canFocus(page, 'markets-create-button')).toBe(false);
    await overlay.nameInput.focus();
    await expect(overlay.nameInput).toBeFocused();

    await overlay.overlayBackground.click({ position: { x: 8, y: 8 } });
    await expect(overlay.nameInput).toBeHidden({ timeout: 5000 });

    expect(await inertRegions(page)).toEqual([]);
    expect(await canFocus(page, 'markets-create-button')).toBe(true);
  });

  test('the sheet, whose scrim and panel are separate siblings and whose button stays live', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/markets');
    await expect(page.getByTestId('markets-create-button')).toBeVisible({ timeout: 10000 });

    const menuButton = page.getByTestId('app-bar-menu-button');
    await menuButton.click();
    await expect(page.getByTestId('app-bar-sheet')).toBeVisible();

    expect(await canFocus(page, 'markets-create-button')).toBe(false);
    for (const part of ['app-bar-sheet', 'app-bar-scrim', 'app-bar-menu-button']) {
      const inert = await page.evaluate(
        (testid) =>
          document.querySelector(`[data-testid="${testid}"]`)?.closest('[inert]') !== null,
        part,
      );
      expect(inert, `${part} marked itself out of play`).toBe(false);
    }
    await menuButton.focus();
    await expect(menuButton).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('app-bar-sheet')).toBeHidden();
    expect(await inertRegions(page)).toEqual([]);
    expect(await canFocus(page, 'markets-create-button')).toBe(true);
  });

  test('the closed sheet is not in the tab order either', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/markets');
    await expect(page.getByTestId('markets-create-button')).toBeVisible({ timeout: 10000 });

    await expect(page.getByTestId('app-bar-sheet')).toHaveCount(0);
    await expect(page.getByTestId('app-bar-scrim')).toHaveCount(0);
  });
});
