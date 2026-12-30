import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedOrganizationMarket } from './helpers/organizationLook';
import { pictureDifference } from './helpers/pictureDifference';
import { seedPhaseMarket, transitionMarket } from './helpers/seedPhaseMarket';
import { placeLink } from './helpers/topBar';
import { uniqueMarketName } from './helpers/uniqueName';
import { withUser } from './helpers/withUser';
import { MarketSetupPage } from './pages/MarketSetupPage';
import { MarketsPage } from './pages/MarketsPage';

interface Look {
  name: string;
  colour: string;
  fill: string;
  edge: string;
  ink: string;
  quiet: string;
  shade: string;
  ground: string;
  groundLine: string;
  line: string;
  words: string;
}

const WHITE = 'rgb(255, 255, 255)';
const HOVER_ON_DARK = 'rgba(255, 255, 255, 0.9)';
const BLACK = 'rgb(0, 0, 0)';
const MM_BLACK = 'rgb(39, 35, 35)';
const MM_BORDER = 'rgba(39, 35, 35, 0.25)';
const MUTED_ON_BEIGE = 'rgba(39, 35, 35, 0.7)';
const GREEN = 'rgb(54, 130, 111)';
const NO_COLOUR = 'rgba(0, 0, 0, 0)';
const SHADE_ON_DARK = 'rgba(255, 255, 255, 0.25)';
const SHADE_ON_LIGHT = 'rgba(39, 35, 35, 0.12)';

const RED: Look = {
  name: 'red',
  colour: '#c8102e',
  fill: 'rgb(200, 16, 46)',
  edge: NO_COLOUR,
  ink: WHITE,
  quiet: 'rgb(247, 222, 226)',
  shade: SHADE_ON_DARK,
  ground: 'rgb(251, 238, 240)',
  groundLine: 'rgb(244, 207, 213)',
  line: 'rgb(200, 16, 46)',
  words: 'rgb(200, 16, 46)',
};

const NAVY: Look = {
  name: 'navy',
  colour: '#1d3557',
  fill: 'rgb(29, 53, 87)',
  edge: NO_COLOUR,
  ink: WHITE,
  quiet: 'rgb(192, 198, 208)',
  shade: SHADE_ON_DARK,
  ground: 'rgb(241, 243, 245)',
  groundLine: 'rgb(212, 217, 223)',
  line: 'rgb(29, 53, 87)',
  words: 'rgb(29, 53, 87)',
};

const PALE_YELLOW: Look = {
  name: 'pale yellow',
  colour: '#f7d774',
  fill: 'rgb(247, 215, 116)',
  edge: MM_BORDER,
  ink: BLACK,
  quiet: 'rgb(69, 60, 32)',
  shade: SHADE_ON_LIGHT,
  ground: 'rgb(253, 243, 215)',
  groundLine: 'rgb(247, 215, 117)',
  line: MM_BORDER,
  words: MM_BLACK,
};

const WHITE_LOOK: Look = {
  name: 'white',
  colour: '#ffffff',
  fill: WHITE,
  edge: MM_BORDER,
  ink: BLACK,
  quiet: 'rgb(71, 71, 71)',
  shade: SHADE_ON_LIGHT,
  ground: WHITE,
  groundLine: MM_BORDER,
  line: MM_BORDER,
  words: MM_BLACK,
};

const LOGO = 'e2e/fixtures/test-floorplan.png';
const SEEDED_WALK_OF_EVERY_WIDTH_MS = 180_000;
const DESK = { width: 1280, height: 800 };
const NARROW_DESK = { width: 1000, height: 800 };
const PHONE = { width: 390, height: 844 };
const EVERY_WIDTH = [DESK, NARROW_DESK, PHONE];

const appBar = (page: Page) => page.getByTestId('app-bar');
const marketName = (page: Page) => page.getByTestId('market-bar-title');
const logo = (page: Page) => appBar(page).getByTestId('organization-logo');
const workspace = (page: Page) => new MarketSetupPage(page);
const marketBar = (page: Page) => workspace(page).marketBar;
const tab = (page: Page, name: string) => workspace(page).marketTab(name);
const rail = (page: Page) => workspace(page).phaseControlPanel;
const currentPhase = (page: Page) => workspace(page).currentPhase;
const dotOf = (step: Locator) => step.getByTestId('phase-step-dot');

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function expectTheLogoBeforeTheName(page: Page, organizationName: string) {
  const image = logo(page).locator('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('alt', organizationName);
  await expect(image).toHaveCSS('object-fit', 'contain');
  const logoBox = await boxOf(logo(page));
  const nameBox = await boxOf(marketName(page));
  expect(logoBox.width).toBeCloseTo(32, 1);
  expect(logoBox.height).toBeCloseTo(32, 1);
  expect(nameBox.x - (logoBox.x + logoBox.width)).toBeCloseTo(8, 1);
  if (page.viewportSize()!.width <= 640) {
    const arrowBox = await boxOf(page.getByTestId('app-bar-back'));
    expect(logoBox.x).toBeGreaterThanOrEqual(arrowBox.x + arrowBox.width);
  }
}

async function expectTheOpenTabInTheInk(page: Page, openTab: string, ink: string) {
  await expect(tab(page, openTab)).toHaveCSS('color', ink);
  await expect(tab(page, openTab)).toHaveCSS('border-bottom-color', ink);
  await expect(tab(page, openTab)).toHaveCSS('border-bottom-width', '2px');
  await expect(tab(page, openTab)).toHaveCSS('background-color', NO_COLOUR);
  await expect(workspace(page).currentTabDot).toHaveCSS('background-color', ink);
}

async function expectTheBarsGround(page: Page, look: Look) {
  await expect(marketBar(page)).toHaveCSS('background-color', look.fill);
  await expect(marketBar(page)).toHaveCSS(
    'background-image',
    `linear-gradient(to top, ${look.edge}, ${look.edge})`,
  );
}

async function expectTheTopToWear(page: Page, look: Look, openTab: 'setup' | 'stats') {
  await expectTheBarsGround(page, look);
  await expectTheOpenTabInTheInk(page, openTab, look.ink);
  await expect(tab(page, 'applications')).toHaveCSS('color', look.quiet);
  await expect(rail(page)).toHaveCSS('background-color', look.ground);
  await expect(rail(page)).toHaveCSS('border-bottom-color', look.groundLine);
  await expect(page.getByTestId('phase-rail-step').first()).toHaveCSS('color', MUTED_ON_BEIGE);
  await expect(currentPhase(page)).toHaveCSS('color', look.words);
  await expect(dotOf(currentPhase(page))).toHaveCSS('background-color', look.fill);
  await expect(dotOf(currentPhase(page))).toHaveCSS('border-top-color', look.line);
}

async function expectTheTopWithoutAColour(page: Page) {
  await expect(marketBar(page)).toHaveCSS('background-color', MM_BLACK);
  await expect(tab(page, 'setup')).toHaveCSS('color', WHITE);
  await expect(tab(page, 'setup')).toHaveCSS('border-bottom-color', GREEN);
  await expect(workspace(page).currentTabDot).toHaveCSS('background-color', GREEN);
  await expect(rail(page)).toHaveCSS('background-color', WHITE);
  await expect(rail(page)).toHaveCSS('border-bottom-color', MM_BORDER);
  await expect(dotOf(currentPhase(page))).toHaveCSS('background-color', GREEN);
  await tab(page, 'applications').hover();
  await expect(tab(page, 'applications')).toHaveCSS('color', HOVER_ON_DARK);
  await expect(tab(page, 'applications')).toHaveCSS('text-decoration-line', 'none');
}

async function barHeightsAtEveryWidth(page: Page) {
  await tab(page, 'stats').click();
  await expect(page.getByRole('heading', { name: 'Who applied' })).toBeVisible();
  const heights: number[] = [];
  for (const size of EVERY_WIDTH) {
    await page.setViewportSize(size);
    heights.push((await boxOf(appBar(page))).height, (await boxOf(marketBar(page))).height);
  }
  await page.setViewportSize(DESK);
  return heights;
}

function expectTheSameHeights(measured: number[], expected: number[]) {
  expect(measured).toHaveLength(expected.length);
  measured.forEach((height, index) => expect(height).toBeCloseTo(expected[index], 1));
}

async function barAndRailPictures(page: Page) {
  await expect(currentPhase(page)).toBeVisible();
  await page.mouse.move(0, 0);
  return [
    await marketBar(page).screenshot({ animations: 'disabled' }),
    await rail(page).screenshot({ animations: 'disabled' }),
  ];
}

async function openFromMarkets(page: Page, name: string) {
  await placeLink(page, 'Markets').click();
  await expect(page.getByTestId('markets-create-button')).toHaveCSS('background-color', GREEN);
  await new MarketsPage(page).openMarket(name);
  await expect(marketName(page)).toHaveText(name);
}

test.describe('the workspace wears the look and drops it on Markets', () => {
  test.describe.configure({ timeout: SEEDED_WALK_OF_EVERY_WIDTH_MS });

  for (const look of [RED, PALE_YELLOW]) {
    test(`a ${look.name} organization’s market, a plain one after it, then Markets`, async ({
      browser,
      request,
    }) => {
      const worn = await seedOrganizationMarket(request, { colour: look.colour, logoPath: LOGO });
      const plain = await seedOrganizationMarket(request, { owner: worn });
      const logoAlone = await seedOrganizationMarket(request, { owner: worn, logoPath: LOGO });

      await withUser(browser, worn.ownerEmail, worn.password, async (page) => {
        await page.setViewportSize(PHONE);
        await page.goto(marketScreenPath(worn.marketId, 'stats'));
        await expectTheLogoBeforeTheName(page, worn.organizationName);
        await expectTheTopToWear(page, look, 'stats');

        await page.goto(marketScreenPath(worn.marketId, 'setup'));
        for (const size of [NARROW_DESK, DESK]) {
          await page.setViewportSize(size);
          await expectTheLogoBeforeTheName(page, worn.organizationName);
          await expectTheTopToWear(page, look, 'setup');
        }
        const heightsWithTheLook = await barHeightsAtEveryWidth(page);

        const logosAsked: string[] = [];
        page.on('request', (asked) => {
          if (asked.url().includes('/organization-logo')) logosAsked.push(asked.url());
        });

        await openFromMarkets(page, plain.marketName);
        const plainPictures = await barAndRailPictures(page);
        await expectTheTopWithoutAColour(page);
        await expect(logo(page)).toHaveCount(0);
        expectTheSameHeights(await barHeightsAtEveryWidth(page), heightsWithTheLook);
        expect(logosAsked).toEqual([]);

        await openFromMarkets(page, logoAlone.marketName);
        await expectTheLogoBeforeTheName(page, logoAlone.organizationName);
        const logoAlonePictures = await barAndRailPictures(page);
        for (const [index, plainPicture] of plainPictures.entries()) {
          expect(pictureDifference(plainPicture, logoAlonePictures[index]).pixels).toBe(0);
        }
        await expectTheTopWithoutAColour(page);
        expectTheSameHeights(await barHeightsAtEveryWidth(page), heightsWithTheLook);

        await placeLink(page, 'Markets').click();
        await expect(page.getByTestId('markets-create-button')).toHaveCSS(
          'background-color',
          GREEN,
        );
        await expect(placeLink(page, 'Markets')).toHaveCSS('color', GREEN);
      });
    });
  }

  for (const look of [RED, NAVY, PALE_YELLOW, WHITE_LOOK]) {
    test(`the tabs of a ${look.name} bar: another tab open, hover, focus and end shades`, async ({
      browser,
      request,
    }) => {
      const worn = await seedOrganizationMarket(request, { colour: look.colour });

      await withUser(browser, worn.ownerEmail, worn.password, async (page) => {
        await page.goto(marketScreenPath(worn.marketId, 'setup'));
        for (const size of [DESK, PHONE]) {
          await page.setViewportSize(size);
          await expectTheOpenTabInTheInk(page, 'setup', look.ink);
        }

        await page.goto(marketScreenPath(worn.marketId, 'stats'));
        await expectTheBarsGround(page, look);
        const solidLine = `${look.ink} 0px 0px 0px 2px inset`;

        for (const size of [DESK, PHONE]) {
          await page.setViewportSize(size);
          await expect(tab(page, 'stats')).not.toHaveAttribute('aria-current', 'step');
          await expect(tab(page, 'stats')).toHaveCSS('color', look.ink);
          await expect(tab(page, 'stats')).toHaveCSS('border-bottom-color', look.ink);
          await expect(tab(page, 'stats')).toHaveCSS('background-color', NO_COLOUR);
          await expect(tab(page, 'setup')).toHaveAttribute('aria-current', 'step');
          await expect(tab(page, 'setup')).toHaveCSS('color', look.quiet);
          await expect(workspace(page).currentTabDot).toHaveCSS('background-color', look.ink);

          for (const name of ['stats', 'setup']) {
            await tab(page, name).focus();
            await expect(tab(page, name)).toHaveCSS('box-shadow', solidLine);
          }
        }

        await page.getByTestId('market-bar-tabs').evaluate((scroller) => {
          scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
        });
        for (const [end, towards] of [
          ['left', 'right'],
          ['right', 'left'],
        ]) {
          await expect(page.getByTestId(`market-bar-tabs-shade-${end}`)).toHaveCSS(
            'background-image',
            `linear-gradient(to ${towards}, ${look.shade}, ${NO_COLOUR})`,
          );
        }

        await page.setViewportSize(DESK);
        await tab(page, 'applications').hover();
        await expect(tab(page, 'applications')).toHaveCSS('color', look.ink);
        await expect(tab(page, 'applications')).toHaveCSS('text-decoration-line', 'underline');
      });
    });
  }

  for (const look of [RED, PALE_YELLOW, WHITE_LOOK]) {
    test(`the phases, the step number and the chosen day wear ${look.name}`, async ({
      browser,
      request,
    }) => {
      const worn = await seedOrganizationMarket(request, { colour: look.colour });
      const { marketId: openMarketId } = await seedPhaseMarket(
        request,
        BACKEND_URL,
        worn.ownerEmail,
        worn.password,
        { intakeMode: 'form', orgId: worn.organizationId },
      );
      await transitionMarket(request, BACKEND_URL, worn.ownerEmail, openMarketId, 'applications');

      await withUser(browser, worn.ownerEmail, worn.password, async (page) => {
        await page.goto(marketScreenPath(openMarketId, 'setup'));
        const passed = dotOf(rail(page).locator('[data-state="done"]').first());
        await expect(passed).toHaveCSS('background-color', look.fill);
        await expect(passed).toHaveCSS('border-top-color', look.line);
        await expect(currentPhase(page)).toHaveCSS('color', look.words);
        await expect(dotOf(currentPhase(page))).toHaveCSS('border-top-color', look.line);

        await page.goto(marketScreenPath(worn.marketId, 'form'));
        const stepNumber = page
          .locator('[data-testid^="form-step-"][aria-current="step"]')
          .getByTestId('step-header-number');
        await expect(stepNumber).toHaveCSS('background-color', look.fill);
        await expect(stepNumber).toHaveCSS('border-top-color', look.line);
        await expect(stepNumber).toHaveCSS('color', look.ink);

        await page.goto(marketScreenPath(worn.marketId, 'setup'));
        const days = page.locator('[data-testid^="setup-dates-day-"]');
        const chosen = days.nth(9);
        const hovered = days.nth(10);
        await chosen.click();
        await hovered.hover();
        await expect(chosen).toHaveAttribute('aria-pressed', 'true');
        await expect(chosen).toHaveCSS('background-color', look.fill);
        await expect(chosen).toHaveCSS('border-top-color', look.line);
        await expect(chosen).toHaveCSS('color', look.ink);
        await expect(chosen).toHaveCSS('font-weight', '600');
        await expect(hovered).toHaveCSS('border-top-color', MM_BORDER);
        await expect(hovered).toHaveCSS('font-weight', '400');

        await chosen.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await expect(chosen).toBeFocused();
        await expect(chosen).toHaveCSS('outline', `2px solid ${look.ink}`);
        await expect(chosen).toHaveCSS('outline-offset', '-2px');
      });
    });
  }

  test('a long name is cut and pushes neither the logo nor a control out', async ({
    browser,
    request,
  }) => {
    const longName = uniqueMarketName('Riverside Night Market of Makers and More');
    const worn = await seedOrganizationMarket(request, {
      colour: RED.colour,
      logoPath: LOGO,
      marketName: longName,
    });

    await withUser(browser, worn.ownerEmail, worn.password, async (page) => {
      await page.goto(marketScreenPath(worn.marketId, 'stats'));

      for (const width of [1280, 1000, 641, 390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await expectTheLogoBeforeTheName(page, worn.organizationName);
        const lastControl =
          width > 640
            ? page.getByTestId('app-bar-account-button')
            : page.getByTestId('app-bar-menu-button');
        await expect(lastControl).toBeInViewport({ ratio: 1 });
        if (width > 640) {
          for (const place of ['Markets', 'Organizations']) {
            await expect(placeLink(page, place)).toBeInViewport({ ratio: 1 });
          }
        }
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
              ),
            { message: `page overflow at ${width}px` },
          )
          .toBeLessThanOrEqual(0);
        if (width <= 1000) {
          const cut = await marketName(page).evaluate(
            (element) => element.scrollWidth - element.clientWidth,
          );
          expect(cut, `the name is cut at ${width}px`).toBeGreaterThan(0);
          await expect(marketName(page)).toHaveCSS('text-overflow', 'ellipsis');
        }
      }
    });
  });

  test('the name holds still while the logo is read, and a logo that fails gives its place up', async ({
    browser,
    request,
  }) => {
    const worn = await seedOrganizationMarket(request, { logoPath: LOGO });

    await withUser(browser, worn.ownerEmail, worn.password, async (page) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/organization-logo?*', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(marketScreenPath(worn.marketId, 'setup'));
      await expect(marketName(page)).toHaveText(worn.marketName);
      await expect(logo(page)).toBeAttached();
      const { x: nameWhileHeld } = await boxOf(marketName(page));

      release();

      await expectTheLogoBeforeTheName(page, worn.organizationName);
      expect((await boxOf(marketName(page))).x).toBeCloseTo(nameWhileHeld, 1);

      await page.unroute('**/organization-logo?*');
      await page.route('**/organization-logo?*', (route) => route.abort());
      await page.reload();

      await expect(marketName(page)).toHaveText(worn.marketName);
      await expect(logo(page)).toHaveCount(0);
      await expect
        .poll(async () => (await boxOf(marketName(page))).x)
        .toBeCloseTo(nameWhileHeld - 40, 1);
    });
  });
});
