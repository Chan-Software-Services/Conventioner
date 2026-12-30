import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { transitionMarket } from './helpers/seedPhaseMarket';
import { marketPagePath, marketScreenPath, vendorPagePath } from './helpers/marketScreens';

test.describe("The rail's addresses", () => {
  test('read whole on a running form market, and the record stays once archived', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form', marketDate: '2099-05-03' },
    );
    const marketPage = page.getByTestId('phase-rail-market-page');
    const vendorPage = page.getByTestId('phase-rail-vendor-page');

    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(marketScreenPath(seed.marketId, 'attendance'));
      await expect(page.getByTestId('phase-rail-checkin')).toHaveCount(0);
      for (const chip of [marketPage, vendorPage]) {
        await expect(chip).toBeVisible();
        const link = chip.locator('a');
        const cut = await link.evaluate(
          (a) => a.scrollWidth > a.clientWidth || a.scrollHeight > a.clientHeight,
        );
        expect(cut, `${await link.textContent()} is cut off at ${width}px`).toBe(false);
      }
    }

    await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'archived');
    await page.goto(marketScreenPath(seed.marketId, 'assignments'));
    await expect(marketPage.locator('a')).toHaveAttribute(
      'href',
      new RegExp(`${marketPagePath(seed.marketSlug)}$`),
    );
    await expect(vendorPage.locator('a')).toHaveAttribute(
      'href',
      new RegExp(`${vendorPagePath(seed.marketSlug)}$`),
    );
  });

  test("Copy stands at the chip's end, however short the address", async ({
    authenticatedPage: page,
  }) => {
    const market = await seedApplicantMarket(
      page.request,
      APP_API,
      TEST_USER.email,
      TEST_USER.password,
      { name: `c${Date.now().toString(36).slice(-5)}` },
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(marketScreenPath(market.marketId, 'applications'));
    for (const testId of ['phase-rail-market-page', 'phase-rail-vendor-page']) {
      const chip = page.getByTestId(testId);
      await expect(chip).toBeVisible();
      const ends = await chip.evaluate((element) => {
        const style = getComputedStyle(element);
        const inner =
          element.getBoundingClientRect().right -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingRight);
        const copy = element.querySelector('button')!.getBoundingClientRect().right;
        return { inner, copy };
      });
      expect(ends.copy, `${testId}'s Copy's right edge`).toBeCloseTo(ends.inner, 0);
    }
  });
});
