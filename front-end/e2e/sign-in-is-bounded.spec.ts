import { test, expect, APP_API, BACKEND_URL, TEST_USER, VendorPage } from './fixtures';
import { HUMAN_CHECK_TOKEN } from './helpers/humanCheck';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { waitForRoomInWindow } from './helpers/signInWindow';

const REQUEST_CODE_PER_CALLER_AND_ADDRESS_LIMIT = 5;
const LONG_ENOUGH_TO_WAIT_FOR_A_FRESH_WINDOW_MS = 120_000;

test('asking for codes past the limit says to wait, and sends nothing more', async ({
  page,
  request,
}) => {
  test.setTimeout(LONG_ENOUGH_TO_WAIT_FOR_A_FRESH_WINDOW_MS);
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await waitForRoomInWindow();
  const address = `flooded-${Date.now()}@example.com`;
  const requestCode = () =>
    page.request.post(
      `${APP_API}/public/markets/${market.marketSlug}/applicant-login/request-code`,
      { data: { email: address, captcha_token: HUMAN_CHECK_TOKEN } },
    );

  for (let i = 0; i < REQUEST_CODE_PER_CALLER_AND_ADDRESS_LIMIT; i += 1) {
    expect((await requestCode()).status()).toBe(200);
  }

  const login = new VendorPage(page);
  await login.goto(market.marketSlug);
  await login.emailInput.fill(address);
  await login.requestButton.click();

  await expect(login.error).toHaveText(
    /^Too many sign-in attempts\. Please try again in \d+ minutes?\.$/,
  );
  await expect(page.getByTestId('vendor-sign-in-email-step')).toBeVisible();
  await expect(login.codeInput).toHaveCount(0);

  const refused = await requestCode();
  expect(refused.status()).toBe(429);
  expect(Number(refused.headers()['retry-after'])).toBeGreaterThan(0);
});
