import { test, expect } from './fixtures';
import { eachWindow, expectLaidOut, openEntry } from './helpers/componentLibrary';

const DRAWN = [
  'red',
  'navy',
  'yellow',
  'white',
  'logo-alone',
  'none',
  'page-red',
  'page-logo-alone',
];

eachWindow('the organization look entry', (size) => {
  test('draws a band for each look, and its logo, inside the window', async ({ page }) => {
    await openEntry(page, 'organization-look');

    for (const look of DRAWN) {
      await expect(page.getByTestId(`library-organization-look-${look}`)).toBeVisible();
    }
    await expect(page.getByTestId('organization-logo').first().locator('img')).toBeVisible();
    await expect(page.getByTestId('library-organization-logo-backdrop')).toHaveCSS(
      'background-color',
      'rgb(200, 16, 46)',
    );
    await expectLaidOut(page, size, 'the organization look entry');
  });
});

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test('a long market name wraps in its band and the page does not scroll sideways', async ({
    page,
  }) => {
    await openEntry(page, 'organization-look');

    const long = page.getByTestId('library-organization-look-long');
    const name = long.getByText('TheLongestNightMarketOfTheWholeSpringSeason');
    const sizes = await name.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(element).fontSize),
    }));

    expect(sizes.height).toBeGreaterThan(sizes.line * 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});
