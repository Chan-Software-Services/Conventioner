import type { Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedTheScreens } from './helpers/seedTheScreens';
import { TablesPage } from './pages/TablesPage';

const SIZES = [
  { name: 'on a phone', viewport: { width: 390, height: 844 } },
  { name: 'at a desk', viewport: { width: 1440, height: 900 } },
] as const;

let bigMarketId: string;

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  ({
    big: { marketId: bigMarketId },
  } = await seedTheScreens(request, BACKEND_URL, TEST_USER.email, TEST_USER.password));
});

const heldInert = (locator: Locator) => locator.evaluate((el) => el.closest('[inert]') !== null);

const focusInside = (page: Page, windowTestid: string) =>
  page.evaluate(
    (testid) =>
      document.querySelector(`[data-testid="${testid}"]`)?.contains(document.activeElement) ??
      false,
    windowTestid,
  );

async function expectTheDialogHoldsThePage(page: Page, dialog: Locator, windowTestid: string) {
  await expect(dialog).toBeVisible();
  await expect.poll(() => focusInside(page, windowTestid)).toBe(true);

  await expect.poll(() => heldInert(page.getByTestId('market-frame'))).toBe(true);
  await expect.poll(() => heldInert(page.getByTestId('phase-rail-menu-button'))).toBe(true);
  await expect.poll(() => heldInert(page.getByTestId('app-bar'))).toBe(true);
  expect(await heldInert(dialog)).toBe(false);

  const controls = dialog.locator(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, a[href]',
  );
  const count = await controls.count();
  expect(count, 'the dialog draws controls').toBeGreaterThan(1);
  await controls.nth(count - 1).focus();
  for (let press = 0; press < count + 1; press++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(
      (testid) =>
        document.activeElement === document.body
          ? 'the browser'
          : document.querySelector(`[data-testid="${testid}"]`)?.contains(document.activeElement)
            ? 'the dialog'
            : (document.activeElement?.getAttribute('data-testid') ??
              document.activeElement?.tagName ??
              'nothing'),
      windowTestid,
    );
    expect(['the dialog', 'the browser'], `Tab ${press + 1} reached ${where}`).toContain(where);
  }
  await expect.poll(() => focusInside(page, windowTestid)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(() => heldInert(page.getByTestId('market-frame'))).toBe(false);
  await expect.poll(() => heldInert(page.getByTestId('app-bar'))).toBe(false);
}

for (const size of SIZES) {
  test(`the change-placement dialog holds the page behind it, ${size.name}`, async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize(size.viewport);
    const tables = new TablesPage(page);
    await page.goto(marketScreenPath(bigMarketId, 'assignments'));
    const seat = tables.tableRows.first().getByTestId('tables-seat-occupied').first();
    await expect(seat).toBeVisible({ timeout: 15000 });

    const change = seat.getByTestId('tables-seat-change');
    await change.focus();
    await page.keyboard.press('Enter');
    await expectTheDialogHoldsThePage(page, tables.dialog, 'placement-dialog-window');

    await expect(change).toBeFocused();
  });
}
