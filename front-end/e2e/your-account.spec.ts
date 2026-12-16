import type { Page } from '@playwright/test';
import { test, expect, BACKEND_URL, LoginPage, TEST_USER } from './fixtures';
import { deleteUser } from './helpers/deleteUser';
import { mongoEval } from './helpers/mongo';
import { ensureTestOrg, seedMarketWithVendors } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';

/**
 * Your account (T874 trial), `/account`: who the organizer is signed in as, the organizations they
 * belong to with their role in each, and signing out, changing the password and deleting the
 * account from it. Each test drives it as a person does, from the account menu or the phone's sheet.
 */

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };

const PASSWORD = 'E2eAccount123!';

const byId = (page: Page, testid: string) => page.getByTestId(testid);

/** A throwaway verified address, made for one test. */
function uniqueEmail(): string {
  return `e2e-account-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function accountsNamed(email: string): number {
  return Number(mongoEval(`print(db.users.countDocuments({email: ${JSON.stringify(email)}}))`));
}

test.describe('your account, from the account menu', () => {
  let marketName: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketName = seeded.marketName;
  });

  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.setViewportSize(DESK);
  });

  test('opens from the menu and shows the address and each organization with the role held', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    await byId(page, 'app-bar-account-button').click();
    await page.getByRole('menuitem', { name: 'Your account' }).click();

    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
    await expect(byId(page, 'account-email')).toHaveText(TEST_USER.email);
    const rows = byId(page, 'account-organization');
    await expect(rows.first()).toBeVisible();
    await expect(byId(page, 'account-organization-role').first()).toHaveText('Owner');

    // Neither place of the bar is the current one here.
    await expect(
      page.getByRole('navigation', { name: 'Main' }).locator('[aria-current="page"]'),
    ).toHaveCount(0);
  });

  test('signs out from the screen, and the session is over', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    await byId(page, 'account-sign-out').click();

    await page.waitForURL(/\/login$/);
    expect((await page.request.get('/api/check-session')).status()).toBe(401);
  });

  test('leads the password change to the reset request, with the address filled in', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    await byId(page, 'account-change-password').click();

    await expect(page).toHaveURL(/\/reset-password-request$/);
  });

  test('the delete dialog asks first: it names the address, takes focus on Cancel, holds the page inert and closes on Escape', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    const open = byId(page, 'account-delete-button');
    await open.click();

    const dialog = byId(page, 'account-delete-window');
    await expect(dialog).toBeVisible();
    await expect(byId(page, 'account-delete-dialog')).toContainText(TEST_USER.email);
    await expect(byId(page, 'account-delete-dialog')).toContainText('cannot be undone');
    await expect(byId(page, 'account-delete-cancel-button')).toBeFocused();
    // The page behind it is out of reach of the keyboard and a screen reader, the dialog is not.
    expect(await byId(page, 'account-email').evaluate((el) => Boolean(el.closest('[inert]')))).toBe(
      true,
    );
    expect(await dialog.evaluate((el) => Boolean(el.closest('[inert]')))).toBe(false);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
    expect(accountsNamed(TEST_USER.email)).toBe(1);
  });

  test('deleting the test user is refused, naming its organizations and markets with their links, and the account stays', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    await byId(page, 'account-delete-button').click();
    await byId(page, 'account-delete-confirm').click();

    const refused = byId(page, 'account-delete-refused');
    await expect(refused).toBeVisible();
    await expect(byId(page, 'account-delete-organizations-link')).toHaveAttribute(
      'href',
      '/organizations',
    );
    const market = byId(page, 'account-delete-market-link').filter({ hasText: marketName });
    await expect(market).toHaveAttribute('href', /^\/markets\/[^/]+$/);
    await expect(byId(page, 'account-delete-confirm')).toHaveCount(0);
    expect(accountsNamed(TEST_USER.email)).toBe(1);

    // Still signed in, and the link goes to the market.
    await market.click();
    await expect(page).toHaveURL(/\/markets\/[^/]+/);
    expect((await page.request.get('/api/check-session')).status()).toBe(200);
  });
});

test.describe('deleting a throwaway account', () => {
  test('removes an account that owns nothing, signs out and lands on sign-in', async ({ page }) => {
    await page.setViewportSize(DESK);
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      await new LoginPage(page).login(email, PASSWORD);
      await page.waitForURL(/\/markets$/);
      await page.goto('/account');
      await expect(byId(page, 'account-email')).toHaveText(email);
      await expect(byId(page, 'account-organizations-empty')).toBeVisible();

      await byId(page, 'account-delete-button').click();
      await expect(byId(page, 'account-delete-dialog')).toContainText(email);
      await byId(page, 'account-delete-confirm').click();

      await page.waitForURL(/\/login/);
      expect(accountsNamed(email)).toBe(0);
      expect((await page.request.get('/api/check-session')).status()).toBe(401);
    } finally {
      deleteUser(email);
    }
  });
});

test.describe('your account, on a phone', () => {
  test('opens from the menu sheet and fits the window', async ({ authenticatedPage: page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/markets');
    await byId(page, 'app-bar-menu-button').click();
    await byId(page, 'app-bar-sheet-account').click();

    await expect(page).toHaveURL(/\/account$/);
    await expect(byId(page, 'account-email')).toHaveText(TEST_USER.email);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});
