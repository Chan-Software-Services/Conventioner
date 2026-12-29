import type { APIRequestContext, Browser, Page, Route } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import { MarketSetupPage } from './pages/MarketSetupPage';
import { OpenApplicationsDialog } from './pages/OpenApplicationsDialog';
import { ReviewersPanel } from './pages/ReviewersPanel';
import {
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import { marketScreenPath, vendorPagePath } from './helpers/marketScreens';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';

const PASSWORD = 'e2epassword123';
const DATE = '2099-08-01';
const CODE = '246813';
const ANA = 'e2e-opening-ana@example.com';
const BEN = 'e2e-opening-ben@example.com';

async function draftWithPeople(request: APIRequestContext) {
  for (const email of [ANA, BEN]) ensureVerifiedUser(email, PASSWORD);
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]), draft: true },
  );
  for (const email of [ANA, BEN]) {
    await grantMarketRole(request, market.marketId, { email, password: PASSWORD }, 'viewer');
  }
  return market;
}

async function apply(
  browser: Browser,
  market: { marketId: string; marketSlug: string },
  name: string,
) {
  const vendor = `${name.toLowerCase()}-${Date.now()}@moss.test`;
  const context = await browser.newContext();
  await hideDevToolsPanel(context);
  try {
    const page = await context.newPage();
    const login = new VendorPage(page);
    await page.goto(vendorPagePath(market.marketSlug));
    await login.requestCode(vendor);
    await expect(login.codeInput).toBeVisible();
    createApplicantLoginChallenge(market.marketId, vendor, CODE);
    await login.enterCode(CODE);
    await login.applyButton.click();
    await expect(login.form).toBeVisible({ timeout: 30000 });
    await login.fullNameInput.fill(`${name} Vendor`);
    await login.tierCheckbox(DATE, 'Gold').check();
    await login.maxDatesInput.fill('1');
    await login.tableChoiceRadio('full').check();
    await login.fillField('business_name', `${name} Prints`);
    await login.fillField('product_type', 'Letterpress cards');
    await login.submit();
    await expect(login.form).toHaveCount(0, { timeout: 10000 });
  } finally {
    await context.close();
  }
  return vendor;
}

async function reviewerOf(page: Page, marketId: string) {
  const listed = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      response.request().resourceType() !== 'document' &&
      response.url().endsWith(`/markets/${marketId}/applications`),
  );
  await page.goto(marketScreenPath(marketId, 'applications'));
  const body = (await (await listed).json()) as {
    applications: Array<{ applicantEmail: string; reviewer: { email: string } | null }>;
  };
  return Object.fromEntries(
    body.applications.map((row) => [row.applicantEmail, row.reviewer?.email ?? null]),
  );
}

test('an Admin opens applications choosing two reviewers, and each new application is dealt to one of them', async ({
  authenticatedPage: page,
  request,
  browser,
}) => {
  const market = await draftWithPeople(request);
  await page.goto(marketScreenPath(market.marketId, 'setup'));
  const opening = new OpenApplicationsDialog(page);
  const { currentPhase } = new MarketSetupPage(page);

  await opening.start();
  await expect(opening.dialog).toContainText('Open applications');
  await expect(opening.dialog).toContainText(
    'Choose no one and everyone reviews first come, first served.',
  );
  await expect(opening.chooser.field).toBeFocused();
  await expect(opening.chooser.chips).toHaveCount(0);
  await opening.chooser.choose(ANA);
  await page.keyboard.press('Escape');
  await expect(opening.chooser.list).toBeHidden();
  await expect(opening.dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opening.dialog).toBeHidden();
  await expect(opening.opener).toBeFocused();
  await expect(currentPhase).toHaveText('Draft');

  await opening.start();
  await expect(opening.chooser.chips).toHaveCount(0);
  await opening.cancel.click();
  await expect(opening.dialog).toBeHidden();
  await expect(opening.opener).toBeFocused();
  const untouched = await request.get(`${BACKEND_URL}/markets/${market.marketId}`);
  expect((await untouched.json()).market.reviewTeam.reviewers).toEqual([]);

  await opening.start();
  await opening.chooser.choose(ANA, BEN);
  await expect(opening.dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opening.chooser.list).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(opening.dialog).toBeHidden();
  await expect(currentPhase).toHaveText('Applications', { timeout: 10000 });
  await expect(page).toHaveURL(/\/applications$/);
  await expect(new ReviewersPanel(page).line).toHaveText(`2 reviewers: ${ANA} and ${BEN}`);

  const first = await apply(browser, market, 'Iris');
  const second = await apply(browser, market, 'Jude');
  const dealt = await reviewerOf(page, market.marketId);
  expect([dealt[first], dealt[second]].sort()).toEqual([ANA, BEN]);
});

async function holdTheWrite(page: Page) {
  const moves: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().endsWith('/transition')) moves.push(sent.url());
  });
  const held: Route[] = [];
  const write = /\/reviewers$/;
  await page.route(write, (route) => {
    held.push(route);
  });
  return { moves, held, write };
}

test('a dialog opened during a write the page left waits for it, and shows its refusal', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await draftWithPeople(request);
  await page.goto(marketScreenPath(market.marketId, 'tools'));
  await page.getByTestId('market-bar-tab-setup').click();
  await expect(page).toHaveURL(/\/setup$/);
  const opening = new OpenApplicationsDialog(page);
  const { moves, held, write } = await holdTheWrite(page);

  await opening.start();
  await opening.chooser.choose(ANA);
  await opening.confirm.click();
  await expect.poll(() => held.length).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/tools$/);

  await opening.start();
  await expect(opening.chooser.chip(ANA)).toBeVisible();
  await opening.confirm.click();
  await expect(opening.confirm).toHaveText('Saving…');
  expect(moves).toEqual([]);

  const words = 'That person cannot be chosen.';
  await held[0]!.fulfill({ status: 400, json: { error: words } });
  await page.unroute(write);
  await expect(opening.error).toHaveText(words);
  await expect(opening.confirm).toHaveText('Open applications');
  await expect(new MarketSetupPage(page).currentPhase).toHaveText('Draft');
  expect(moves).toEqual([]);
});

test('opening with no one ticked opens as before: the first application is dealt to nobody', async ({
  authenticatedPage: page,
  request,
  browser,
}) => {
  const market = await draftWithPeople(request);
  await page.goto(marketScreenPath(market.marketId, 'setup'));
  await new OpenApplicationsDialog(page).openWith();
  await expect(new MarketSetupPage(page).currentPhase).toHaveText('Applications', {
    timeout: 10000,
  });
  await expect(new ReviewersPanel(page).none).toBeVisible();

  const vendor = await apply(browser, market, 'Kit');
  expect((await reviewerOf(page, market.marketId))[vendor]).toBeNull();
});
