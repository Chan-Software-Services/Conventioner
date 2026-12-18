import { test, expect, TEST_USER, LoginPage, PasswordResetPage } from './fixtures';
import { newAccountLink, plantAccountLink } from './helpers/accountSecrets';
import { deleteUser } from './helpers/deleteUser';
import { ensureVerifiedUser } from './helpers/verifiedUser';

const REGISTER_PASSWORD = 'E2eRegister123!';
const NEW_PASSWORD = 'E2eNewPass456!';
function uniqueEmail(): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `e2e-auth-${ts}-${rand}@example.com`;
}

test.describe('Authentication journeys', () => {
  // ── Journey 1: Register new user ───────────────────────────────────
  test.describe('Register new user', () => {
    test('registers with valid credentials and shows success message', async ({ page }) => {
      const email = uniqueEmail();

      await page.route('**/register', async (route) => {
        const body = route.request().postDataJSON();
        expect(body.email).toBe(email);
        expect(body.password).toBe(REGISTER_PASSWORD);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            msg: 'Account created. Check your email to verify your account.',
          }),
        });
      });

      const loginPage = new LoginPage(page);
      await loginPage.goto();
      await loginPage.switchToRegister();
      await expect(loginPage.registerForm).toBeVisible();

      await loginPage.registerEmailInput.fill(email);
      await loginPage.registerPasswordInput.fill(REGISTER_PASSWORD);
      await loginPage.registerPasswordConfirmInput.fill(REGISTER_PASSWORD);
      await loginPage.registerSubmitButton.click();

      await expect(loginPage.registerSuccessMessage).toBeVisible({
        timeout: 10000,
      });
      await expect(loginPage.registerSuccessMessage).toContainText('Account created.');
    });

    test('shows error when passwords do not match', async ({ page }) => {
      const email = uniqueEmail();

      // Intercept to prevent real API call (CAPTCHA key not set)
      await page.route('**/register', async (route) => {
        await route.abort();
      });

      const loginPage = new LoginPage(page);
      await loginPage.goto();
      await loginPage.switchToRegister();

      await loginPage.registerEmailInput.fill(email);
      await loginPage.registerPasswordInput.fill(REGISTER_PASSWORD);
      await loginPage.registerPasswordConfirmInput.fill('DifferentPass1!');
      await loginPage.registerSubmitButton.click();

      await expect(loginPage.registerErrorMessage).toBeVisible();
      await expect(loginPage.registerErrorMessage).toContainText('do not match');
    });
  });

  // ── Journey 2: Password reset full flow ────────────────────────────
  test.describe('Password reset', () => {
    test('requests password reset and shows success message', async ({ page }) => {
      const email = uniqueEmail();

      // Navigate via login page's "Forgot password?" link.
      const loginPage = new LoginPage(page);
      await loginPage.goto();
      await loginPage.forgotPasswordLink.click();
      await page.waitForURL('**/reset-password-request', { timeout: 5000 });

      const resetPage = new PasswordResetPage(page);
      await expect(resetPage.requestForm).toBeVisible();

      // Intercept the API call so we can proceed without a real email service.
      await page.route('**/request-password-reset', async (route) => {
        const body = route.request().postDataJSON();
        expect(body.email).toBe(email);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            msg: 'If an account exists, a password reset email has been sent.',
          }),
        });
      });

      await resetPage.fillRequestEmail(email);
      await resetPage.clickRequestSubmit();

      await expect(resetPage.requestSuccessMessage).toBeVisible({
        timeout: 10000,
      });
    });

    test('completes the full reset flow with a planted reset link', async ({ page, request }) => {
      const email = uniqueEmail();

      // Step 1: Make a verified account, as the fixture users are made.
      ensureVerifiedUser(email, REGISTER_PASSWORD);

      try {
        // Step 2: Request a password reset via the back-end API.
        const resetReqRes = await request.post('/api/request-password-reset', {
          data: { email },
          headers: { 'Content-Type': 'application/json' },
        });
        expect(resetReqRes.ok()).toBeTruthy();

        // Step 3: The account keeps only the link's hash, so plant a link the spec knows in
        // place of the one mailed.
        const token = newAccountLink();
        plantAccountLink(email, 'reset', token);

        // Step 4: Navigate to the reset page with the link, signed out, the way the
        // person the email went to arrives. `/check-session` is deliberately not stubbed: it
        // answering 401 is the condition this page has to survive (E26/F01/S01).

        // Intercept the reset-password API call to verify the correct
        // payload is sent and to return success.
        let resetPayload: Record<string, unknown> | null = null;
        await page.route('**/reset-password', async (route) => {
          resetPayload = route.request().postDataJSON();
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ msg: 'Password changed.' }),
          });
        });

        await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);

        const resetPage = new PasswordResetPage(page);
        await expect(resetPage.resetForm).toBeVisible({ timeout: 10000 });
        await resetPage.resetPassword(NEW_PASSWORD);

        await expect(resetPage.resetSuccessMessage).toBeVisible({
          timeout: 10000,
        });
        await expect(resetPage.resetSuccessMessage).toContainText('Password changed.');

        expect(resetPayload).toBeDefined();
        expect(resetPayload!.token).toBe(token);
        expect(resetPayload!.new_password).toBe(NEW_PASSWORD);
      } finally {
        deleteUser(email);
      }
    });
  });

  // ── Journey 4: Login error states + session expiry ─────────────────
  test.describe('Login error states', () => {
    test('shows error for wrong password', async ({ page }) => {
      const loginPage = new LoginPage(page);
      await loginPage.goto();

      await loginPage.fillEmail(TEST_USER.email);
      await loginPage.fillPassword('wrong-password-123');
      await loginPage.clickSubmit();

      await expect(loginPage.errorMessage).toBeVisible({ timeout: 10000 });
      await expect(loginPage.errorMessage).toContainText('That email and password do not match.');
    });

    test('redirects to login when session is absent', async ({ page }) => {
      // Clear any stored user data to simulate expired/absent session
      await page.goto('/organizations');
      // If no user in localStorage, the router guard redirects to /login
      await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('redirects to login from protected route with no session', async ({ page }) => {
      await page.goto('/markets');
      await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('shows error for invalid OTP code', async ({ page }) => {
      const loginPage = new LoginPage(page);
      await loginPage.goto();
      await loginPage.switchToOtp();
      await expect(loginPage.otpForm).toBeVisible();

      // Intercept the request-otp call so we can proceed without a real email
      await page.route('**/request-otp', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ msg: 'OTP sent' }),
        });
      });

      // Request OTP for the test user
      await loginPage.otpEmailInput.fill(TEST_USER.email);
      await loginPage.otpSubmitButton.click();

      // Wait for the OTP code input to appear
      await expect(loginPage.otpCodeInput).toBeVisible({ timeout: 10000 });

      // Submit with a wrong OTP
      await loginPage.otpCodeInput.fill('000000');
      await loginPage.otpSubmitButton.click();

      await expect(loginPage.otpErrorMessage).toBeVisible({ timeout: 10000 });
      await expect(loginPage.otpErrorMessage).toContainText('That code is not right.');
    });
  });
});
