import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, VendorPage } from './fixtures';
import { MarketPage } from './pages/MarketPage';
import { PublicMapPage } from './pages/PublicMapPage';
import { seedOrganizationMarket } from './helpers/organizationLook';
import {
  anApplicantEmail,
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { seedMarketDayMap } from './helpers/seedMarketDayMap';
import { transitionMarket } from './helpers/seedPhaseMarket';
import { marketNameToSlug } from './helpers/seeds';
import { signInOnThePage, VENDOR_CODE } from './helpers/vendorSignIn';

const RED = 'rgb(200, 16, 46)';
const RED_STRIP = 'rgb(144, 12, 33)';
const RED_GROUND = 'rgb(251, 238, 240)';
const RED_GROUND_LINE = 'rgb(244, 207, 213)';
const WHITE = 'rgb(255, 255, 255)';
const GREEN = 'rgb(54, 130, 111)';
const GREY = 'rgb(119, 116, 116)';
const BLUE = 'rgb(26, 111, 139)';
const BLUE_CHIP = 'rgb(223, 235, 239)';
const GREEN_CHIP = 'rgb(223, 235, 232)';
const GREEN_WORDS = 'rgb(42, 104, 88)';
const REFUSAL_EDGE = 'rgb(192, 57, 43)';
const REFUSAL_GROUND = 'rgb(246, 227, 225)';
const REFUSAL_WORDS = 'rgb(169, 50, 38)';

const LOGO = 'e2e/fixtures/test-floorplan.png';
const DATES = ['2099-08-01', '2099-08-08'];
const SEEDED_VENDOR_WALK_MS = 180_000;

const LAYOUTS = [
  {
    at: 'a phone',
    window: { width: 390, height: 844 },
    marketBandPadding: '24px 16px',
    underTheBand: 12,
    cardWidth: (bandWidth: number) => bandWidth - 24,
    insideTheCard: '16px',
  },
  {
    at: 'a desk',
    window: { width: 1440, height: 900 },
    marketBandPadding: '32px 16px',
    underTheBand: 24,
    cardWidth: () => 640,
    insideTheCard: '24px',
  },
];

type Layout = (typeof LAYOUTS)[number];

async function aPublicMarket(
  request: APIRequestContext,
  look: { colour?: string; logoPath?: string },
) {
  const organization = await seedOrganizationMarket(request, look);
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    organization.ownerEmail,
    organization.password,
    { orgId: organization.organizationId, setupObject: planSetupObject(DATES) },
  );
  return {
    ...market,
    ownerEmail: organization.ownerEmail,
    organizationName: organization.organizationName,
    draftSlug: marketNameToSlug(organization.marketName),
  };
}

function successfulLogoRequests(page: Page): string[] {
  const served: string[] = [];
  page.on('response', (response) => {
    if (/\/public\/markets\/[^/]+\/logo/.test(response.url()) && response.ok())
      served.push(response.url());
  });
  return served;
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error('nothing drawn to measure');
  return found;
}

const centre = (drawn: { x: number; width: number }) => drawn.x + drawn.width / 2;

async function expectStackedInTheMiddle(band: Locator, parts: Locator[]) {
  const middle = centre(await box(band));
  let above = 0;
  for (const part of parts) {
    const drawn = await box(part);
    expect(drawn.y).toBeGreaterThanOrEqual(above);
    const offCentre = Math.abs(centre(drawn) - middle);
    expect(offCentre, `${part} stands in the middle`).toBeLessThanOrEqual(1);
    above = drawn.y + drawn.height;
  }
}

async function expectTheLogosTile(band: Locator) {
  const tile = band.getByTestId('organization-logo');
  await expect(tile).toHaveCSS('background-color', WHITE);
  await expect(tile).toHaveCSS('padding', '4px');
  await expect(tile.locator('img')).toHaveCSS('width', '44px');
  await expect(tile.locator('img')).toHaveCSS('object-fit', 'contain');
}

async function expectTheRefusalsColours(refusal: Locator) {
  await expect(refusal).toHaveCSS('background-color', REFUSAL_GROUND);
  await expect(refusal).toHaveCSS('border-top-color', REFUSAL_EDGE);
  await expect(refusal).toHaveCSS('color', REFUSAL_WORDS);
}

async function expectNoSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

async function expectTheGroundToReachTheWindowsEnd(page: Page) {
  const ground = page.getByTestId(/^(market|vendor)-page$/);
  await expect(ground).toHaveCSS('background-color', RED_GROUND);
  await expect
    .poll(() =>
      ground.evaluate((element) => {
        element.scrollIntoView({ block: 'end' });
        return Math.max(0, Math.round(window.innerHeight - element.getBoundingClientRect().bottom));
      }),
    )
    .toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function expectNoStripBesideTheBand(page: Page) {
  const band = page.getByTestId('organization-band');
  await expect
    .poll(() =>
      band.evaluate((element) => window.innerWidth - element.getBoundingClientRect().right),
    )
    .toBe(0);
}

async function expectTheRedBandAndCard(page: Page, layout: Layout) {
  const band = page.getByTestId('organization-band');
  const card = page.getByTestId('banded-page-column');
  await expect(band).toHaveCSS('background-color', RED);
  await expect(band).toHaveCSS('color', WHITE);
  await expect(band).toHaveCSS('border-bottom-width', '6px');
  await expect(band).toHaveCSS('border-bottom-color', RED_STRIP);
  await expect(card).toHaveCSS('background-color', WHITE);
  await expect(card).toHaveCSS('border-top-width', '1px');
  await expect(card).toHaveCSS('border-top-color', RED_GROUND_LINE);
  await expect(card).toHaveCSS('padding-left', layout.insideTheCard);
  await expect(card).toHaveCSS('padding-top', layout.insideTheCard);

  const bar = await box(page.getByTestId('app-bar'));
  const drawnBand = await box(band);
  const drawnCard = await box(card);
  expect(drawnBand.x).toBe(0);
  expect(drawnBand.width).toBe(bar.width);
  expect(Math.round(drawnBand.y - (bar.y + bar.height))).toBe(0);
  expect(Math.round(drawnCard.y - (drawnBand.y + drawnBand.height))).toBe(layout.underTheBand);
  expect(drawnCard.width).toBe(layout.cardWidth(drawnBand.width));
  expect(Math.abs(centre(drawnCard) - centre(drawnBand))).toBeLessThanOrEqual(1);
  await expectTheGroundToReachTheWindowsEnd(page);
}

async function expectConventionersOwnBar(page: Page) {
  const bar = page.getByTestId('app-bar');
  await expect(bar).toHaveCSS('background-color', WHITE);
  await expect(bar.getByTestId('app-bar-logo')).toBeVisible();
}

async function expectTheBarsLinkToTurnGreen(page: Page) {
  const link = page.getByTestId('app-bar').getByTestId('app-bar-vendor-link');
  await link.hover();
  await expect(link).toHaveCSS('color', GREEN);
}

test.describe('The vendor’s pages wear the organization’s look', () => {
  test.describe.configure({ timeout: SEEDED_VENDOR_WALK_MS });

  for (const layout of LAYOUTS) {
    test(`the market page of a red organization at ${layout.at}`, async ({ page, request }) => {
      const market = await aPublicMarket(request, { colour: '#c8102e', logoPath: LOGO });
      const marketPage = new MarketPage(page);
      await page.setViewportSize(layout.window);
      await marketPage.goto(market.marketSlug);

      const band = page.getByTestId('organization-band');
      const logo = band.getByTestId('organization-logo');
      await expect(logo).toBeVisible();
      await expect(band).toContainText(market.organizationName);
      await expect(band).toHaveCSS('padding', layout.marketBandPadding);
      await expect(marketPage.name).toHaveCSS('font-size', '26px');
      await expectTheLogosTile(band);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(market.marketName);

      await expectStackedInTheMiddle(band, [
        logo,
        marketPage.name,
        band.getByText(market.organizationName),
        marketPage.dates,
      ]);

      await expect(marketPage.applyLink).toHaveCSS('background-color', RED);
      await expect(marketPage.applyLink).toBeInViewport({ ratio: 1 });
      await expectTheRedBandAndCard(page, layout);
      await expectNoStripBesideTheBand(page);
      await expectConventionersOwnBar(page);
      await expectTheBarsLinkToTurnGreen(page);

      await page.setViewportSize({ width: 320, height: 640 });
      await expectNoSidewaysScroll(page);
    });

    test(`the vendor page of a red organization at ${layout.at}, signed out and in`, async ({
      page,
      request,
    }) => {
      const market = await aPublicMarket(request, { colour: '#c8102e', logoPath: LOGO });
      const vendor = new VendorPage(page);
      const email = anApplicantEmail('look');
      await page.setViewportSize(layout.window);
      await vendor.goto(market.marketSlug);

      const band = page.getByTestId('organization-band');
      await expect(band.getByTestId('organization-logo')).toBeVisible();
      await expect(band).toContainText(market.organizationName);
      await expect(band).toHaveCSS('padding', '16px');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveCSS('font-size', '20px');
      await expectTheLogosTile(band);
      await expectStackedInTheMiddle(band, [
        band.getByTestId('organization-logo'),
        page.locator('h1'),
        band.getByText(market.organizationName),
      ]);
      await page.setViewportSize({ width: 320, height: 640 });
      await expectNoSidewaysScroll(page);
      await page.setViewportSize(layout.window);
      await vendor.emailInput.fill(email);
      await expect(vendor.requestButton).toHaveCSS('background-color', RED);
      await expectTheRedBandAndCard(page, layout);
      await expectConventionersOwnBar(page);

      await vendor.requestCode(email);
      await expect(vendor.rememberMe).toHaveCSS('accent-color', GREY);
      await vendor.enterCode('000000');
      await expectTheRefusalsColours(vendor.error);

      await vendor.goto(market.marketSlug);
      let answerTheRead = () => {};
      const held = new Promise<void>((resolve) => (answerTheRead = resolve));
      await page.route('**/public/markets/*/applicant/application', async (route) => {
        await held;
        await route.continue();
      });
      await vendor.requestCode(email);
      createApplicantLoginChallenge(market.marketId, email, VENDOR_CODE);
      await vendor.enterCode(VENDOR_CODE);
      await expect(page.getByTestId('vendor-page-loading')).toBeVisible();
      await expect(band).toHaveCSS('background-color', RED);
      await expect(band.getByTestId('organization-logo')).toBeVisible();
      answerTheRead();
      await vendor.signedInAs.waitFor();
      await expect(band).toHaveCSS('padding', '16px');
      await expect(page.locator('h1')).toHaveCount(1);
      const signOut = vendor.signOutButton;
      await signOut.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(signOut).toHaveCSS('outline-color', GREY);
      await expect(vendor.applyButton).toHaveCSS('background-color', RED);
      await expectTheRedBandAndCard(page, layout);

      await vendor.applyButton.click();
      await expect(vendor.submitButton).toHaveCSS('background-color', RED);
      await expect(vendor.tierCheckbox(DATES[0], 'Gold')).toHaveCSS('accent-color', GREY);
      await expectTheRedBandAndCard(page, layout);
      await page.setViewportSize({ width: 320, height: 640 });
      await expectNoSidewaysScroll(page);
      await page.setViewportSize(layout.window);

      await vendor.fullNameInput.fill('Fixture Vendor');
      await vendor.fillField('business_name', 'Fixture Prints');
      await vendor.fillField('product_type', 'Letterpress cards');
      await vendor.tierCheckbox(DATES[0], 'Gold').check();
      await vendor.notAvailableCheckbox(DATES[1]).check();
      await vendor.maxDatesInput.fill('1');
      await vendor.tableChoiceRadio('full').check();
      seedApprovedVendor(market.marketId, anApplicantEmail('reviewed'), {
        dates: [DATES[0]],
        tiers: ['Gold'],
      });
      await transitionMarket(
        request,
        BACKEND_URL,
        market.ownerEmail,
        market.marketId,
        'assignment',
      );
      await vendor.submitButton.click();
      await expect(vendor.formError).toContainText('Applications are no longer open');
      await expectTheRefusalsColours(vendor.formError);

      seedApprovedVendor(market.marketId, email, {
        dates: [DATES[0]],
        tiers: ['Gold'],
        sections: ['Main Hall'],
        fullName: 'Fixture Vendor',
      });
      await vendor.goto(market.marketSlug);
      await expect(vendor.status).toHaveCSS('background-color', BLUE_CHIP);
      await expect(vendor.status).toHaveCSS('border-top-color', BLUE);
      await expect(vendor.status).toHaveCSS('color', BLUE);
      await expectTheGroundToReachTheWindowsEnd(page);
    });
  }

  test('a logo with no colour gives a white band, with no strip, ground or card', async ({
    page,
    request,
  }) => {
    const market = await aPublicMarket(request, { logoPath: LOGO });
    const marketPage = new MarketPage(page);
    await marketPage.goto(market.marketSlug);

    const band = page.getByTestId('organization-band');
    await expect(band.getByTestId('organization-logo')).toBeVisible();
    await expect(band).toContainText(market.organizationName);
    await expect(band).toHaveCSS('background-color', WHITE);
    await expect(band).toHaveCSS('border-bottom-width', '1px');
    await expect(page.getByTestId(/^(market|vendor)-page$/)).not.toHaveCSS(
      'background-color',
      RED_GROUND,
    );
    await expect(page.getByTestId('banded-page-column')).toHaveCSS('border-top-width', '0px');
    await expect(marketPage.applyLink).toHaveCSS('background-color', GREEN);
  });

  test('while they load, the market and vendor pages of a coloured organization are drawn where they stay', async ({
    page,
    request,
  }) => {
    const market = await aPublicMarket(request, { colour: '#c8102e', logoPath: LOGO });
    const pageRead = '**/public/markets/*/vendor-page';
    for (const [path, name] of [
      [`/${market.marketSlug}`, 'market-page'],
      [`/${market.marketSlug}/vendor`, 'vendor-page'],
    ]) {
      let answerTheRead = () => {};
      const held = new Promise<void>((resolve) => (answerTheRead = resolve));
      await page.route(pageRead, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(path);
      await expect(page.getByTestId(`${name}-loading`)).toBeVisible();
      const whileLoading = await box(page.getByTestId(name));
      answerTheRead();
      await expect(page.getByTestId('organization-band')).toBeVisible();
      const loaded = await box(page.getByTestId(name));
      expect({ x: loaded.x, y: loaded.y }, name).toEqual({ x: whileLoading.x, y: whileLoading.y });
      await page.unroute(pageRead);
    }
  });

  test('an organization with no look is not named, and the pages stay as they were', async ({
    page,
    request,
  }) => {
    const market = await aPublicMarket(request, {});
    const marketPage = new MarketPage(page);
    await marketPage.goto(market.marketSlug);

    await expect(marketPage.applyLink).toHaveCSS('background-color', GREEN);
    const heading = await box(page.getByTestId('organization-band'));
    const bar = await box(page.getByTestId('app-bar'));
    expect([heading.width, Math.round(heading.y - bar.y - bar.height)]).toEqual([608, 32]);
    await expect(marketPage.name).toHaveCSS('font-weight', '400');
    await expect(page.locator('body')).not.toContainText(market.organizationName);
    await expect(page.getByTestId(/^(market|vendor)-page$/)).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await expect(page.getByTestId('banded-page-column')).toHaveCSS('display', 'contents');

    const vendor = new VendorPage(page);
    await vendor.goto(market.marketSlug);
    await vendor.emailInput.fill(anApplicantEmail('plain'));
    await expect(vendor.requestButton).toHaveCSS('background-color', GREEN);
    await expect(page.locator('h1')).toHaveCSS('font-weight', '400');
    await expect(page.locator('body')).not.toContainText(market.organizationName);
    await expect(page.getByTestId('banded-page-column')).toHaveCSS('display', 'contents');
  });

  test('on a market day the open map wears no look, and the blue notice and green table card keep their colours', async ({
    page,
    request,
  }) => {
    const organization = await seedOrganizationMarket(request, {
      colour: '#c8102e',
      logoPath: LOGO,
    });
    const market = await seedMarketDayMap(
      request,
      BACKEND_URL,
      organization.ownerEmail,
      organization.password,
      { orgId: organization.organizationId, publicMap: true },
    );
    const logos = successfulLogoRequests(page);
    const map = new PublicMapPage(page);
    await map.goto(market.slug);

    await expect(map.heading).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('organization-band')).toHaveCount(0);
    await expect(page.getByTestId('organization-logo')).toHaveCount(0);
    expect(logos).toEqual([]);
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--brand-fill').trim(),
      ),
    ).toBe('#36826f');
    await expectConventionersOwnBar(page);
    await expectTheBarsLinkToTurnGreen(page);

    const vendor = new VendorPage(page);
    await vendor.gotoWithDoorCode(market.slug, 'ABC123');
    await expect(page.getByTestId('organization-band')).toHaveCSS('background-color', RED);
    await expect(vendor.selfCheckInOff).toHaveCSS('background-color', BLUE_CHIP);
    await expect(vendor.selfCheckInOff).toHaveCSS('border-top-color', BLUE);
    await expect(vendor.selfCheckInOff).toHaveCSS('color', BLUE);

    await vendor.goto(market.slug);
    await signInOnThePage(vendor, market.marketId, market.vendors[1].email);
    await expect(page.getByTestId('organization-band')).toHaveCSS('background-color', RED);
    await expect(vendor.status).toContainText('You have a table');
    await expect(vendor.status).toHaveCSS('background-color', GREEN_CHIP);
    await expect(vendor.status).toHaveCSS('border-top-color', GREEN);
    await expect(vendor.status).toHaveCSS('color', GREEN_WORDS);
  });

  test('an address that is not public wears no look and serves no logo', async ({
    page,
    request,
  }) => {
    const market = await aPublicMarket(request, { colour: '#c8102e', logoPath: LOGO });
    const logos = successfulLogoRequests(page);
    const marketPage = new MarketPage(page);

    for (const path of [`/${market.draftSlug}`, `/${market.draftSlug}/vendor`]) {
      await page.goto(path);
      await expect(page.getByTestId('page-not-found')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('organization-band')).toHaveCount(0);
    }
    expect(logos).toEqual([]);
    const asked = await request.get(`${BACKEND_URL}/public/markets/${market.draftSlug}/logo`);
    expect(asked.status()).toBe(404);

    await marketPage.goto(market.marketSlug);
    await expect(page.getByTestId('organization-logo')).toBeVisible();
    await expect.poll(() => logos.length).toBeGreaterThan(0);
  });
});
