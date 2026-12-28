import { test, expect, BACKEND_URL, TEST_USER, VendorPage } from './fixtures';
import { HUMAN_CHECK_TOKEN } from './helpers/humanCheck';
import { vendorPagePath } from './helpers/marketScreens';
import {
  seedApplicantMarket,
  seedApplicationDoc,
  createApplicantLoginChallenge,
  anApplicantEmail,
  type ApplicantMarketSeed,
} from './helpers/seedApplicantMarket';

const KNOWN_CODE = '123456';

const REQUEST_CODE_MESSAGE = {
  message: "We've sent a code to this address.",
};

const RETRY = {
  message: "That code isn't right. Check you typed the newest code and try again.",
  codeState: 'retry',
};

const SPENT = {
  message: 'That code no longer works. Send yourself a new code.',
  codeState: 'spent',
};

test.describe('Public applicant login - anti-oracle', () => {
  let market: ApplicantMarketSeed;
  let applicantEmail: string;
  let unknownEmail: string;

  test.beforeEach(async ({ request }) => {
    market = await seedApplicantMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    applicantEmail = anApplicantEmail();
    unknownEmail = anApplicantEmail('nobody');
  });

  test('(a) request-code returns the same message for known and unknown emails', async ({
    request,
  }) => {
    seedApplicationDoc(market.marketId, applicantEmail);

    const knownRes = await request.post(
      `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant-login/request-code`,
      { data: { email: applicantEmail, captcha_token: HUMAN_CHECK_TOKEN } },
    );
    expect(knownRes.status()).toBe(200);
    const knownBody = await knownRes.json();

    const unknownRes = await request.post(
      `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant-login/request-code`,
      { data: { email: unknownEmail, captcha_token: HUMAN_CHECK_TOKEN } },
    );
    expect(unknownRes.status()).toBe(200);
    const unknownBody = await unknownRes.json();

    expect(knownBody).toEqual(REQUEST_CODE_MESSAGE);
    expect(unknownBody).toEqual(knownBody);
  });

  test('(b) verify-code answers a wrong try "retry" and every dead code one identical "spent"', async ({
    request,
  }) => {
    const verify = (email: string, code: string) =>
      request.post(
        `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant-login/verify-code`,
        { data: { email, code } },
      );
    createApplicantLoginChallenge(market.marketId, applicantEmail, KNOWN_CODE);

    const wrongRes = await verify(applicantEmail, '000001');
    expect(wrongRes.status()).toBe(401);
    expect(await wrongRes.json()).toEqual(RETRY);

    expect((await verify(applicantEmail, KNOWN_CODE)).status()).toBe(200);
    const usedRes = await verify(applicantEmail, KNOWN_CODE);
    const neverAskedRes = await verify(unknownEmail, KNOWN_CODE);

    expect(usedRes.status()).toBe(401);
    expect(neverAskedRes.status()).toBe(401);
    expect(await usedRes.text()).toEqual(await neverAskedRes.text());
    expect(await usedRes.json()).toEqual(SPENT);
  });

  test('(c) after five wrong tries even the right code fails', async ({ request }) => {
    createApplicantLoginChallenge(market.marketId, applicantEmail, KNOWN_CODE);
    const verify = (code: string) =>
      request.post(
        `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant-login/verify-code`,
        { data: { email: applicantEmail, code } },
      );

    for (const wrong of ['000001', '000002', '000003', '000004']) {
      expect(await (await verify(wrong)).json()).toEqual(RETRY);
    }
    expect(await (await verify('000005')).json()).toEqual(SPENT);

    const correctRes = await verify(KNOWN_CODE);
    expect(correctRes.status()).toBe(401);
    expect(await correctRes.json()).toEqual(SPENT);
  });

  test("the vendor page's sign-in goes from the email step to the code step", async ({ page }) => {
    const login = new VendorPage(page);

    await login.goto(market.marketSlug);
    await expect(login.emailInput).toBeVisible();
    await expect(login.requestButton).toBeVisible();

    await login.requestCode(applicantEmail);

    await expect(login.codeInput).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByText(`We've sent a code to ${applicantEmail}. Only the newest one works.`),
    ).toBeVisible();
  });

  test('a wrong code says so through the UI, and the field is ready for another', async ({
    page,
  }) => {
    const login = new VendorPage(page);

    await login.goto(market.marketSlug);
    await login.requestCode(applicantEmail);
    await expect(login.codeInput).toBeVisible({ timeout: 5000 });

    await login.enterCode('000000');
    await expect(login.error).toHaveText(RETRY.message);
    await expect(login.codeInput).toHaveValue('');

    await login.enterCode('111111');
    await expect(login.error).toHaveText(RETRY.message);
  });

  test('a successful verification signs the vendor in on the page', async ({ page }) => {
    const login = new VendorPage(page);
    const knownCode = KNOWN_CODE;

    seedApplicationDoc(market.marketId, applicantEmail);
    createApplicantLoginChallenge(market.marketId, applicantEmail, knownCode);

    await page.route('**/applicant-login/request-code', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(REQUEST_CODE_MESSAGE),
      });
    });

    await login.goto(market.marketSlug);
    await login.requestCode(applicantEmail);
    await expect(login.codeInput).toBeVisible({ timeout: 5000 });

    await login.enterCode(knownCode);

    await expect(login.signedInAs).toContainText(applicantEmail, { timeout: 5000 });
    await expect(page).toHaveURL(new RegExp(`${vendorPagePath(market.marketSlug)}$`));
    await expect(login.status).toContainText('Submitted');
  });
});
