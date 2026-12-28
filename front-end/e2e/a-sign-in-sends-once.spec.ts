import { test, expect, LoginPage } from './fixtures';

const CODE_SENT = 'If an account exists for that address, a sign-in code has been sent to it.';

test('Send code pressed twice sends one request, and "code sent" stays', async ({ page }) => {
  const login = new LoginPage(page);
  const address = `e2e-sends-once-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  let sent = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/request-otp', async (route) => {
    sent += 1;
    await released;
    await route.continue();
  });

  await login.goto();
  await login.switchToOtp();
  await login.otpEmailInput.fill(address);
  await login.otpSubmitButton.dblclick();

  await expect.soft(login.otpSubmitButton).toHaveText('Sending…');
  await expect.soft(login.otpSubmitButton).toBeDisabled();

  release();

  await expect(login.otpSuccessMessage).toHaveText(CODE_SENT);
  await expect(login.otpCodeInput).toBeVisible();
  await expect(login.otpErrorMessage).toBeHidden();
  await expect(login.otpSubmitButton).toHaveText('Sign in');
  expect(sent).toBe(1);
});
