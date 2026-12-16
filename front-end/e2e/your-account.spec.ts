import { test, expect, LoginPage, TEST_USER } from './fixtures';
import type { Page } from '@playwright/test';
import { deleteUser } from './helpers/deleteUser';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { mongoEval } from './helpers/mongo';

/**
 * Your account (T874), `/account`: who is signed in, the organizations they belong to with their
 * role in each, Sign out, the password change, and Delete account, which asks first and which the
 * server refuses to an account that owns an organization or is a market's Owner.
 *
 * The two ends of Delete are held on real accounts: a throwaway that owns nothing is deleted and
 * lands on sign in; the fixture organizer owns an organization and markets, so it is refused,
 * names them with their links, and is still there afterwards.
 */

const PASSWORD = 'E2eAccount123!';

function uniqueEmail(): string {
  return `e2e-account-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** How many accounts hold `email`, read straight from Mongo. */
function accountsHolding(email: string): number {
  return Number(mongoEval(`print(db.users.countDocuments({email: ${JSON.stringify(email)}}))`));
}

const heading = (page: Page) => page.getByTestId('account-heading');
const dialog = (page: Page) => page.getByTestId('account-delete-window');

test.describe('Your account, what it shows', () => {
  test('names the signed-in address and each organization with the role in it', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');

    await expect(heading(page)).toHaveText('Your account');
    await expect(page.getByTestId('account-email')).toHaveText(TEST_USER.email);
    const rows = page.getByTestId('account-organization');
    await expect(rows.first()).toBeVisible();
    // The fixture organizer made its organization, so it owns it.
    await expect(rows.filter({ hasText: 'Owner' }).first()).toBeVisible();
    // Neither of the bar's places is current here.
    await expect(page.getByTestId('app-bar').locator('[aria-current="page"]')).toHaveCount(0);
  });

  test('says an account in no organization is in none', async ({ page }) => {
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      const signIn = new LoginPage(page);
      await signIn.login(email, PASSWORD);
      await signIn.waitForMarkets();
      await page.goto('/account');

      await expect(page.getByTestId('account-email')).toHaveText(email);
      await expect(page.getByTestId('account-organizations')).toContainText(
        'You are not in any organization.',
      );
    } finally {
      deleteUser(email);
    }
  });

  test('a signed-out visit goes to sign in and comes back', async ({ page }) => {
    await page.goto('/account');

    await expect(page).toHaveURL(/\/login\?next=\/account$/);
  });
});

test.describe('Your account, Sign out and Change password', () => {
  test('Change password leads to the password-reset request, with the address filled in', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    await page.getByTestId('account-change-password').click();

    await expect(page).toHaveURL(/\/reset-password-request$/);
    await expect(page.getByTestId('password-reset-request-email-input')).toHaveValue(
      TEST_USER.email,
    );
  });

  test('Sign out ends the sign-in and lands on sign in', async ({ authenticatedPage: page }) => {
    await page.goto('/account');
    await page.getByTestId('account-sign-out').click();

    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get('/api/check-session')).status()).toBe(401);
  });
});

test.describe('Your account, Delete account', () => {
  test('a throwaway account that owns nothing is deleted after it is asked, and lands on sign in', async ({
    page,
  }) => {
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      const signIn = new LoginPage(page);
      await signIn.login(email, PASSWORD);
      await signIn.waitForMarkets();
      await page.goto('/account');

      const open = page.getByTestId('account-delete-button');
      await open.click();
      await expect(dialog(page)).toBeVisible();
      await expect(page.getByTestId('account-delete-dialog')).toContainText(email);
      await expect(page.getByTestId('account-delete-dialog')).toContainText('cannot be undone');
      // A destructive question opens on Cancel; nothing is sent until it is confirmed.
      await expect(page.getByTestId('account-delete-cancel-button')).toBeFocused();
      expect(accountsHolding(email)).toBe(1);

      await page.getByTestId('account-delete-confirm').click();

      await expect(page).toHaveURL(/\/login$/);
      expect(accountsHolding(email)).toBe(0);
      expect((await page.request.get('/api/check-session')).status()).toBe(401);
    } finally {
      deleteUser(email);
    }
  });

  test('the dialog is a dialog: the page behind is inert, Escape and Cancel close it, focus goes back', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    const open = page.getByTestId('account-delete-button');
    await open.click();
    await expect(dialog(page)).toBeVisible();
    expect(await open.evaluate((el) => el.closest('[inert]') !== null)).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(open).toBeFocused();

    await open.click();
    await page.getByTestId('account-delete-cancel-button').click();
    await expect(dialog(page)).toBeHidden();
    await expect(open).toBeFocused();
    expect(accountsHolding(TEST_USER.email)).toBe(1);
  });

  test('is refused to the fixture organizer, who owns an organization and markets, and deletes nothing', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    await page.getByTestId('account-delete-button').click();
    await page.getByTestId('account-delete-confirm').click();

    const refused = page.getByTestId('account-delete-refused');
    await expect(refused).toBeVisible();
    await expect(page.getByTestId('account-delete-confirm')).toHaveCount(0);
    await expect(page.getByTestId('account-delete-close')).toBeFocused();

    const organization = refused.locator('a[href="/organizations"]');
    await expect(organization.first()).toBeVisible();
    const markets = refused.locator('a[href^="/markets/"]');
    await expect(markets.first()).toBeVisible();

    // Still here: on the page, signed in, with the account in the database.
    await expect(page).toHaveURL(/\/account$/);
    expect((await page.request.get('/api/check-session')).status()).toBe(200);
    expect(accountsHolding(TEST_USER.email)).toBe(1);

    // A market named is the way to it.
    const href = await markets.first().getAttribute('href');
    await markets.first().click();
    await expect(page).toHaveURL(new RegExp(`${href}(/.*)?$`));
  });

  test('a refusal asked again is a question again, until it is answered again', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/account');
    const open = page.getByTestId('account-delete-button');
    await open.click();
    await page.getByTestId('account-delete-confirm').click();
    await expect(page.getByTestId('account-delete-refused')).toBeVisible();

    await page.getByTestId('account-delete-close').click();
    await expect(dialog(page)).toBeHidden();
    await open.click();

    await expect(page.getByTestId('account-delete-refused')).toHaveCount(0);
    await expect(page.getByTestId('account-delete-confirm')).toBeVisible();
  });
});
