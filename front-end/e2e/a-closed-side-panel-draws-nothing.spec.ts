import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, LoginPage } from './fixtures';
import { pageBarWidth, withClassicBars } from './helpers/classicBars';
import { openEntry } from './helpers/componentLibrary';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { settle } from './helpers/settle';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';

const TALLER_THAN_THE_PAGE = { width: 1920, height: 1080 };
const SHORTER_THAN_THE_PAGE = { width: 1920, height: 400 };
const RIGHT_EDGE_BAND = 64;
const APPLICANT = 'closed-panel@example.com';
const THE_DRAWER = ['vendors-detail-panel', 'vendors-detail-overlay'];
const THE_SIDE_PANEL = ['library-side-panel-window', 'library-side-panel-background'];
const WHAT_A_SLIDE_CHANGES = ['transform', 'opacity', 'visibility'];
const THE_DRAWER_SLIDES = 'vendors-detail-panel transform';
const THE_SIDE_PANEL_SLIDES = 'library-side-panel-window transform';

async function theRightEdgeAsDrawn(page: Page): Promise<Buffer> {
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  const { width, height } = page.viewportSize()!;
  return page.screenshot({
    clip: { x: width - RIGHT_EDGE_BAND, y: 0, width: RIGHT_EDGE_BAND, height },
  });
}

async function expectTheClosedPanelDrawsNothing(
  page: Page,
  where: string,
  panelTestids: string[],
): Promise<void> {
  const withThePanel = await theRightEdgeAsDrawn(page);
  const outOfThePage = await page.addStyleTag({
    content: `${panelTestids.map((testid) => `[data-testid="${testid}"]`).join(', ')} { display: none !important; }`,
  });
  const withoutThePanel = await theRightEdgeAsDrawn(page);
  await outOfThePage.evaluate((style) => (style as HTMLStyleElement).remove());

  const sameEdge = withThePanel.equals(withoutThePanel);
  if (!sameEdge) {
    await test.info().attach(`${where}, with the closed panel`, {
      body: withThePanel,
      contentType: 'image/png',
    });
    await test.info().attach(`${where}, with the closed panel out of the page`, {
      body: withoutThePanel,
      contentType: 'image/png',
    });
  }
  expect(
    sameEdge,
    `${where}: the window's right edge is drawn the same with the closed panel as with it out of the page`,
  ).toBe(true);
}

function reservedBarRoom(page: Page): Promise<number> {
  return page.evaluate(
    () => window.innerWidth - document.documentElement.getBoundingClientRect().width,
  );
}

async function recordEachSlideOfAPanel(page: Page): Promise<void> {
  await page.addInitScript(
    ({ testids, properties }) => {
      const slides: string[] = [];
      Object.assign(window, { slidesOfThePanels: slides });
      document.addEventListener('transitionrun', (event) => {
        if (!properties.includes(event.propertyName)) return;
        for (const testid of testids) {
          const part = document.querySelector(`[data-testid="${testid}"]`);
          if (part && (event.target as Element).contains(part)) {
            slides.push(`${testid} ${event.propertyName}`);
          }
        }
      });
    },
    { testids: [...THE_DRAWER, ...THE_SIDE_PANEL], properties: WHAT_A_SLIDE_CHANGES },
  );
}

async function theSlidesSoFar(page: Page): Promise<string[]> {
  await settle(page);
  return page.evaluate(
    () => (window as unknown as { slidesOfThePanels: string[] }).slidesOfThePanels,
  );
}

async function openAndCloseTheDrawer(page: Page, marketId: string): Promise<string[]> {
  const all = new ApplicationsAllPage(page);
  await all.goto(marketId);
  await all.open(APPLICANT);
  await expect(all.drawerClose).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(all.drawer).toBeHidden();
  return theSlidesSoFar(page);
}

async function openAndCloseTheSidePanel(page: Page): Promise<string[]> {
  const sidePanel = page.getByTestId('library-side-panel-window');
  await openEntry(page, 'proposals');
  await expect(sidePanel).toBeAttached();
  await page.getByTestId('library-panel-open').click();
  await expect(page.getByTestId('library-side-panel-body')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sidePanel).toBeHidden();
  return theSlidesSoFar(page);
}

test('with reduced motion on, the vendor drawer and the side panel open and close without a slide, and with it off they slide', async ({
  page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  seedApplicationWithStatus(marketId, 'open', APPLICANT);
  await recordEachSlideOfAPanel(page);
  await new LoginPage(page).signInToMarkets(TEST_USER.email, TEST_USER.password);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await openAndCloseTheDrawer(page, marketId),
    'what slid, faded or waited to hide as the drawer opened and closed, reduced motion on',
  ).toEqual([]);
  expect(
    await openAndCloseTheSidePanel(page),
    'what slid, faded or waited to hide as the side panel opened and closed, reduced motion on',
  ).toEqual([]);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(
    await openAndCloseTheDrawer(page, marketId),
    'what slid as the drawer opened and closed, reduced motion off',
  ).toContain(THE_DRAWER_SLIDES);
  expect(
    await openAndCloseTheSidePanel(page),
    'what slid as the side panel opened and closed, reduced motion off',
  ).toContain(THE_SIDE_PANEL_SLIDES);
});

test('a closed vendor drawer and a closed side panel draw nothing in a window whose scroll bars take room', async ({
  playwright,
  baseURL,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  seedApplicationWithStatus(marketId, 'open', APPLICANT);

  await withClassicBars({ playwright, baseURL }, TALLER_THAN_THE_PAGE, async (page) => {
    await new LoginPage(page).signInToMarkets(TEST_USER.email, TEST_USER.password);
    const all = new ApplicationsAllPage(page);
    await all.goto(marketId);
    await expect(all.rows).toHaveCount(1);
    expect(await pageBarWidth(page), 'no bar on a page too short to scroll').toBe(0);
    expect(await reservedBarRoom(page), "the bar's room, kept with no bar").toBeGreaterThan(0);
    await expectTheClosedPanelDrawsNothing(page, 'a page too short to scroll', THE_DRAWER);
    await expect(all.drawer).toBeHidden();

    await page.setViewportSize(SHORTER_THAN_THE_PAGE);
    await expect
      .poll(() => pageBarWidth(page), 'the bar of a page that scrolls')
      .toBeGreaterThan(0);
    await expectTheClosedPanelDrawsNothing(page, 'a page that scrolls', THE_DRAWER);

    await all.open(APPLICANT);
    await expect(all.drawerClose).toBeFocused();
    await expect(all.drawer).toBeInViewport({ ratio: 1 });
    await expect
      .poll(
        () =>
          all.drawer.evaluate(
            (panel) =>
              document.documentElement.getBoundingClientRect().right -
              panel.getBoundingClientRect().right,
          ),
        "the open drawer's right edge, from the page's",
      )
      .toBe(0);
    await page.keyboard.press('Escape');
    await expect(all.drawer).toBeHidden();

    await openEntry(page, 'proposals');
    await expect(page.getByTestId('library-side-panel-window')).toBeAttached();
    await expect(page.getByTestId('library-side-panel-window')).toBeHidden();
    await expectTheClosedPanelDrawsNothing(page, "the library's side panel", THE_SIDE_PANEL);
  });
});
