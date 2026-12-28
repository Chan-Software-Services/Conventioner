import { test, expect, BACKEND_URL, LoginPage, PasswordResetPage, TEST_USER } from './fixtures';
import { deleteUser } from './helpers/deleteUser';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { marketSetupPath } from './helpers/marketScreens';
import { mongoEval } from './helpers/mongo';
import { newAccountLink, plantAccountLink, storedAccountLinkHash } from './helpers/accountSecrets';
import { seedDraftMarket } from './helpers/seedDraftMarket';

const PASSWORD = 'E2eLinks123!';
const NEW_PASSWORD = 'E2eLinksNew456!';

function uniqueEmail(): string {
  return `e2e-links-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function userField(email: string, field: string): string {
  return mongoEval(`print(db.users.findOne({email: ${JSON.stringify(email)}}).${field})`);
}

function mailedResetLink(email: string): string {
  const token = newAccountLink();
  plantAccountLink(email, 'reset', token);
  return token;
}

test.describe('Account links, opened signed out', () => {
  test('a reset link shows the form, and the new password signs in', async ({ page, request }) => {
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      expect((await request.post('/api/request-password-reset', { data: { email } })).ok()).toBe(
        true,
      );
      const token = mailedResetLink(email);

      await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);
      const reset = new PasswordResetPage(page);
      await expect(reset.resetForm).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveURL(/\/reset-password\?token=/);

      await reset.resetPassword(NEW_PASSWORD);
      await expect(reset.resetSuccessMessage).toBeVisible();

      await page.goto('/login');
      await new LoginPage(page).login(email, NEW_PASSWORD);
      await expect(page).toHaveURL(/\/markets$/);
    } finally {
      deleteUser(email);
    }
  });

  test('a real verification link shows its confirmation', async ({ page, request }) => {
    const email = uniqueEmail();
    const created = await request.post('/api/register', {
      data: { email, password: PASSWORD, captcha_token: 'e2e' },
    });
    expect(created.status(), await created.text()).toBe(201);
    try {
      expect(storedAccountLinkHash(email, 'verify')).toMatch(/^[0-9a-f]{64}$/);
      const token = newAccountLink();
      plantAccountLink(email, 'verify', token);

      await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
      await expect(page.getByTestId('email-verification-success-message')).toBeVisible();
      await expect(page).toHaveURL(/\/verify-email\?token=/);
      expect(userField(email, 'email_verified')).toBe('true');
    } finally {
      deleteUser(email);
    }
  });

  test('the reset-request page loads directly, with the logo alone', async ({ page }) => {
    await page.goto('/reset-password-request');
    const reset = new PasswordResetPage(page);
    await expect(reset.requestForm).toBeVisible();
    await expect(reset.requestEmailInput).toHaveValue('');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/reset-password-request$/);
    const bar = page.getByTestId('app-bar');
    await expect(bar.getByAltText('Conventioner', { exact: true })).toBeVisible();
    await expect(bar.getByRole('link')).toHaveCount(0);
    await expect(bar.getByRole('button')).toHaveCount(0);
  });
});

test.describe('Changing a password, signed in', () => {
  test('the whole way from the account menu, in one browser, and the new password signs in', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      const signIn = new LoginPage(page);
      const account = page.getByTestId('app-bar-account-button');
      await signIn.login(email, PASSWORD);
      await expect(account).toHaveText(email);

      await account.click();
      await page.getByRole('menuitem', { name: 'Change password' }).click();
      const reset = new PasswordResetPage(page);
      await expect(reset.requestEmailInput).toHaveValue(email);

      await reset.clickRequestSubmit();
      await expect(reset.requestSuccessMessage).toBeVisible();
      const token = mailedResetLink(email);

      await page.clock.install();
      await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);
      await expect(reset.resetForm).toBeVisible();
      await page.clock.pauseAt(Date.now() + 60_000);
      await expect(account).toHaveText(email);
      await expect(reset.resetBackLink).toHaveText('Back to Markets');

      await reset.resetPassword(NEW_PASSWORD);
      await expect(reset.resetSuccessMessage).toBeVisible();
      await expect(reset.resetBackLink).toHaveText('Back to sign in');
      await expect(account).toHaveCount(0);
      await expect(page.getByTestId('app-bar').getByRole('link')).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe('/reset-password');

      await page.clock.resume();
      await expect(page).toHaveURL(/\/login$/);
      await expect(signIn.submitButton).toBeVisible();
      await expect(page.getByTestId('login-session-ended')).toHaveCount(0);
      await expect(account).toHaveCount(0);

      await signIn.login(email, PASSWORD);
      await expect(page.getByTestId('login-error-message')).toBeVisible();

      await signIn.login(email, NEW_PASSWORD);
      await expect(account).toHaveText(email);
    } finally {
      deleteUser(email);
    }
  });

  test('a link for another account ends the session of the browser it is finished in', async ({
    pageSignedInByTheForm: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const email = uniqueEmail();
    ensureVerifiedUser(email, PASSWORD);
    try {
      await page.goto(marketSetupPath(marketId));
      const day = page.locator('[data-testid^="setup-dates-day-"]').first();
      await expect(day).toBeVisible();

      expect((await request.post('/api/request-password-reset', { data: { email } })).ok()).toBe(
        true,
      );
      const token = mailedResetLink(email);
      const other = await page.context().newPage();
      await other.goto(`/reset-password?token=${encodeURIComponent(token)}`);
      const reset = new PasswordResetPage(other);
      await reset.resetPassword(NEW_PASSWORD);
      await expect(reset.resetSuccessMessage).toBeVisible();
      await expect(other).toHaveURL(/\/login$/);

      await expect(page.getByTestId('app-bar-account-button')).toHaveCount(0);
      expect((await other.request.get('/api/check-session')).status()).toBe(401);

      const save = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' && /\/markets\/[^/]+\/plan$/.test(response.url()),
      );
      await day.click();
      expect((await save).status()).toBe(401);
      await expect(page).toHaveURL(/\/login\?.*ended=1/);
      await expect(page.getByTestId('login-session-ended')).toBeVisible();
    } finally {
      deleteUser(email);
      const deleted = await request.delete(`${BACKEND_URL}/markets/${marketId}`);
      expect(deleted.ok(), await deleted.text()).toBeTruthy();
    }
  });
});
