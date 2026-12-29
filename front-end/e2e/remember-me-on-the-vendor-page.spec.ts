import { test, expect, BACKEND_URL, TEST_USER, VendorPage } from './fixtures';
import {
  createApplicantLoginChallenge,
  seedApplicantMarket,
  type ApplicantMarketSeed,
} from './helpers/seedApplicantMarket';
import { mongoEval } from './helpers/mongo';

const CODE = '602914';

let market: ApplicantMarketSeed;

test.beforeEach(async ({ request }) => {
  mongoEval('db.sign_in_attempts.deleteMany({})');
  market = await seedApplicantMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
});

const COOKIE = () => `__Host-vendor_remember_${market.marketId}`;

async function signInWithTheCode(vendorPage: VendorPage, vendor: string, remember: boolean) {
  await vendorPage.goto(market.marketSlug);
  await vendorPage.requestCode(vendor);
  createApplicantLoginChallenge(market.marketId, vendor, CODE);
  await expect(vendorPage.rememberMe).not.toBeChecked();
  if (remember) await vendorPage.rememberMe.check();
  await vendorPage.enterCode(CODE);
  await expect(vendorPage.signedInAs).toContainText(vendor);
}

test('a vendor who ticks Remember me is signed straight in in a new tab, until they sign out', async ({
  page,
  context,
}) => {
  const vendor = `remembered-${Date.now()}@example.com`;
  await signInWithTheCode(new VendorPage(page), vendor, true);

  const cookies = await context.cookies();
  const remembered = cookies.find((c) => c.name === COOKIE());
  expect(remembered?.httpOnly).toBe(true);
  expect(remembered?.secure).toBe(true);
  expect(remembered?.sameSite).toBe('None');
  expect(remembered?.path).toBe('/');
  expect(remembered?.domain.startsWith('.')).toBe(false);
  expect(await page.evaluate(() => document.cookie)).not.toContain('vendor_remember_');

  const secondTabPage = await context.newPage();
  const secondTab = new VendorPage(secondTabPage);
  await secondTab.goto(market.marketSlug);
  await expect(secondTab.signedInAs).toContainText(vendor);
  await expect(secondTab.emailStep).toHaveCount(0);

  const panel = secondTabPage.locator('#__vue-devtools-container__');
  await expect(panel).toBeAttached();
  await expect(panel).toHaveCSS('display', 'none');

  await secondTab.signOutButton.click();
  await expect(secondTab.emailInput).toBeVisible();
  expect((await context.cookies()).map((c) => c.name)).not.toContain(COOKIE());

  const thirdTab = new VendorPage(await context.newPage());
  await thirdTab.goto(market.marketSlug);
  await expect(thirdTab.emailInput).toBeVisible();
  await expect(thirdTab.signedInAs).toHaveCount(0);
});

test('a device holding a cookie the server refuses is asked for a code, and the browser drops it', async ({
  page,
  context,
}) => {
  const vendor = `refused-${Date.now()}@example.com`;
  await signInWithTheCode(new VendorPage(page), vendor, true);
  const [held] = (await context.cookies()).filter((c) => c.name === COOKIE());
  await context.addCookies([{ ...held, value: 'not-the-secret' }]);

  const secondTab = new VendorPage(await context.newPage());
  await secondTab.goto(market.marketSlug);

  await expect(secondTab.emailInput).toBeVisible();
  expect((await context.cookies()).map((c) => c.name)).not.toContain(COOKIE());
});

test('a vendor who leaves it unticked is asked for a code in a new tab', async ({
  page,
  context,
}) => {
  const vendor = `not-remembered-${Date.now()}@example.com`;
  await signInWithTheCode(new VendorPage(page), vendor, false);

  const secondTab = new VendorPage(await context.newPage());
  await secondTab.goto(market.marketSlug);

  await expect(secondTab.emailInput).toBeVisible();
  await expect(secondTab.signedInAs).toHaveCount(0);
  await expect(new VendorPage(page).signedInAs).toContainText(vendor);
});

test("a remembered vendor whose tab's sign-in has ended is signed straight back in, with no code", async ({
  page,
}) => {
  const vendor = `ended-${Date.now()}@example.com`;
  const vendorPage = new VendorPage(page);
  await signInWithTheCode(vendorPage, vendor, true);

  const spoilt = await page.evaluate(() => {
    const key = 'conventioner.applicantSession';
    const session = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    const token = `${String(session.token).split('.').slice(0, 2).join('.')}.spoilt`;
    sessionStorage.setItem(key, JSON.stringify({ ...session, token }));
    return token;
  });
  await page.reload();

  await expect(vendorPage.signedInAs).toContainText(vendor);
  await expect(vendorPage.emailStep).toHaveCount(0);
  const kept = await page.evaluate(() => sessionStorage.getItem('conventioner.applicantSession'));
  expect(JSON.parse(kept ?? '{}').token).not.toBe(spoilt);
});
