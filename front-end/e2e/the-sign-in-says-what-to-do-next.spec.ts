import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, LoginPage } from './fixtures';
import { deleteUser } from './helpers/deleteUser';
import {
  detectLayout,
  gates,
  minTargetAt,
  SPACE_SCALE,
  TYPE_SCALE,
} from './helpers/layoutDetectors';
import { forgetSignInCode, plantSignInCode, storedAccountLinkHash } from './helpers/accountSecrets';
import { mongoEval } from './helpers/mongo';
import { ROOM_IN_WINDOW_WAIT_MS, waitForRoomInWindow } from './helpers/signInWindow';
import { ensureVerifiedUser } from './helpers/verifiedUser';

const DO_NOT_MATCH = 'That email and password do not match.';
const VERIFY_FIRST = 'Verify your email address first: we sent you a link when you registered.';
const RESENT = 'If that address needs verifying, a new link is on its way.';
const CODE_SENT = 'If an account exists for that address, a sign-in code has been sent to it.';
const WRONG_CODE = 'That code is not right.';
const PASSWORD = 'E2eSignInWords123!';
const TOO_MANY =
  /^Too many sign-in attempts\. Try again in \d+ minutes?, or reset your password\. Forgot password\?$/;
const ASKED_TOO_OFTEN = /^You have asked several times\. Try again in \d+ minutes?\.$/;

const WIDTHS = [
  { name: 'a phone', viewport: { width: 390, height: 844 } },
  { name: 'a desk', viewport: { width: 1440, height: 900 } },
];

function uniqueEmail(): string {
  return `e2e-sign-in-words-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function expectItSaysItWell(page: Page): Promise<void> {
  const { width } = page.viewportSize()!;
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(width),
  });
  expect(findings.filter((f) => gates(f, width))).toEqual([]);
  await expect(page.getByTestId('auth-card')).not.toContainText(/log ?in/i);
}

for (const { name, viewport } of WIDTHS) {
  test.describe(`the sign-in's messages, on ${name}`, () => {
    test.use({ viewport });

    test('a wrong password and an address with no account say the same, and offer a reset', async ({
      page,
    }) => {
      const login = new LoginPage(page);
      await login.goto();

      await login.login(TEST_USER.email, 'not-the-password-123');
      await expect(login.errorMessage).toHaveText(`${DO_NOT_MATCH} Forgot password?`);
      await expectItSaysItWell(page);

      await login.login(uniqueEmail(), 'not-the-password-123');
      await expect(login.errorMessage).toHaveText(`${DO_NOT_MATCH} Forgot password?`);

      await login.errorForgotPasswordLink.click();
      await expect(page).toHaveURL(/\/reset-password-request$/);
    });

    test('an address that needs verifying offers the link again, and sends it', async ({
      page,
      request,
    }) => {
      const email = uniqueEmail();
      const created = await request.post('/api/register', {
        data: { email, password: PASSWORD, captcha_token: 'e2e' },
      });
      expect(created.status(), await created.text()).toBe(201);
      try {
        const login = new LoginPage(page);
        await login.goto();

        await login.login(email, PASSWORD);
        await expect(login.errorMessage).toHaveText(VERIFY_FIRST);
        await expect(login.resendVerificationButton).toHaveText('Send the link again');
        await expectItSaysItWell(page);

        const before = storedAccountLinkHash(email, 'verify');
        await login.resendVerificationButton.click();
        await expect(login.successMessage).toHaveText(RESENT);
        await expect(login.errorMessage).toBeHidden();
        await expect(login.resendVerificationButton).toHaveCount(0);
        const after = storedAccountLinkHash(email, 'verify');
        expect(after).toMatch(/^[0-9a-f]{64}$/);
        expect(after).not.toBe(before);
        await expectItSaysItWell(page);
      } finally {
        deleteUser(email);
      }
    });

    test('a few wrong passwords cost nothing: the right one signs in', async ({ page }) => {
      const email = uniqueEmail();
      ensureVerifiedUser(email, PASSWORD);
      try {
        const login = new LoginPage(page);
        for (let i = 0; i < 3; i++) {
          await login.login(email, `not-the-password-${i}`);
          await expect(login.errorMessage).toHaveText(`${DO_NOT_MATCH} Forgot password?`);
        }

        await login.login(email, PASSWORD);

        await login.waitForMarkets();
      } finally {
        deleteUser(email);
        mongoEval('db.sign_in_attempts.deleteMany({})');
      }
    });

    test('past the limit the screen says how long to wait, and offers a reset', async ({
      page,
      request,
      expectAccessible,
    }) => {
      test.setTimeout(test.info().timeout + ROOM_IN_WINDOW_WAIT_MS);
      await waitForRoomInWindow();
      const email = uniqueEmail();
      ensureVerifiedUser(email, PASSWORD);
      try {
        for (let i = 0; i < 10; i++) {
          const wrong = await request.post('/api/login', {
            data: { email, password: `not-the-password-${i}` },
          });
          expect(wrong.status()).toBe(401);
        }
        const login = new LoginPage(page);

        await login.login(email, PASSWORD);

        await expect(login.errorMessage).toHaveText(TOO_MANY);
        await expect(login.errorForgotPasswordLink).toHaveText('Forgot password?');
        await expectItSaysItWell(page);
        await expectAccessible('the sign-in, past its limit');
        await login.errorForgotPasswordLink.click();
        await expect(page).toHaveURL(/\/reset-password-request$/);
      } finally {
        deleteUser(email);
        mongoEval('db.sign_in_attempts.deleteMany({})');
      }
    });

    test('past its limit, asking for a reset link says how long to wait', async ({
      page,
      request,
      expectAccessible,
    }) => {
      test.setTimeout(test.info().timeout + ROOM_IN_WINDOW_WAIT_MS);
      await waitForRoomInWindow();
      const email = uniqueEmail();
      ensureVerifiedUser(email, PASSWORD);
      try {
        for (let i = 0; i < 5; i++) {
          const asked = await request.post('/api/request-password-reset', { data: { email } });
          expect(asked.status()).toBeLessThan(500);
        }
        await page.goto('/reset-password-request');

        await page.getByTestId('password-reset-request-email-input').fill(email);
        await page.getByTestId('password-reset-request-submit-button').click();

        await expect(page.getByTestId('password-reset-request-error-message')).toHaveText(
          ASKED_TOO_OFTEN,
        );
        await expect(page.getByTestId('password-reset-request-success-message')).toBeHidden();
        await expectItSaysItWell(page);
        await expectAccessible('asking for a reset link, past its limit');
      } finally {
        deleteUser(email);
        mongoEval('db.sign_in_attempts.deleteMany({})');
      }
    });

    test('a wrong code replaces the "code sent" line', async ({ page }) => {
      const login = new LoginPage(page);
      await login.goto();
      await page.route('**/request-otp', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ msg: CODE_SENT }),
        }),
      );
      await login.switchToOtp();
      await login.otpEmailInput.fill(TEST_USER.email);
      await login.otpSubmitButton.click();
      await expect(login.otpSuccessMessage).toHaveText(CODE_SENT);
      plantSignInCode(TEST_USER.email, '246810');
      try {
        await login.otpCodeInput.fill('135791');
        await login.otpSubmitButton.click();

        await expect(login.otpErrorMessage).toHaveText(WRONG_CODE);
        await expect(login.otpSuccessMessage).toBeHidden();
        await expectItSaysItWell(page);
      } finally {
        forgetSignInCode(TEST_USER.email);
      }
    });
  });
}
