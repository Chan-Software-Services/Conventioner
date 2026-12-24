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
