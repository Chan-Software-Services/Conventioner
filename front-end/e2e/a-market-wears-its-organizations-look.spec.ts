import { test, expect } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedOrganizationMarket } from './helpers/organizationLook';
import { withUser } from './helpers/withUser';

const RED = 'rgb(200, 16, 46)';
const WHITE = 'rgb(255, 255, 255)';
const GREEN = 'rgb(54, 130, 111)';
const SEEDED_WALK_TO_MARKETS_MS = 90_000;

test.describe('A market wears its organization’s look', () => {
  test.describe.configure({ timeout: SEEDED_WALK_TO_MARKETS_MS });

  test('its main button and current tab take the colour, and Markets is green again', async ({
    browser,
    request,
  }) => {
    const seed = await seedOrganizationMarket(request, {
      colour: '#c8102e',
      logoPath: 'e2e/fixtures/test-floorplan.png',
    });

    await withUser(browser, seed.ownerEmail, seed.password, async (page) => {
      await page.goto(marketScreenPath(seed.marketId, 'form'));
      const currentTab = page
        .getByTestId('app-bar')
        .getByRole('link', { name: 'Markets', exact: true });
      const mainButton = page.getByTestId('phase-rail-fix');
      await expect(mainButton).toHaveCSS('background-color', RED);
      await expect(mainButton).toHaveCSS('color', WHITE);
      await expect(currentTab).toHaveAttribute('aria-current', 'page');
      await expect(currentTab).toHaveCSS('color', RED);

      await currentTab.click();

      const newMarket = page.getByTestId('markets-create-button');
      await expect(newMarket).toHaveCSS('background-color', GREEN);
      await expect(currentTab).toHaveCSS('color', GREEN);
    });
  });
});
