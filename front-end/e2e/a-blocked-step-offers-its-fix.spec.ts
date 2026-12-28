import { test, expect, TEST_USER, APP_API } from './fixtures';
import { marketSetupPath } from './helpers/marketScreens';
import { savePlan } from './helpers/savePlan';
import { completePlan } from './helpers/seeds';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';

test.describe('A blocked step offers its fix', () => {
  test('a draft with no location offers Add a location, and it leads to Market Setup', async ({
    authenticatedPage: page,
  }, testInfo) => {
    const seed = await seedPhaseMarket(page.request, APP_API, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await savePlan(page.request, APP_API, TEST_USER.email, seed.marketId, {
      ...completePlan(),
      locations: [],
      sections: [{ name: 'Hall A', tier: { id: 1, name: 'Gold' }, count: 5 }],
    });

    await page.goto(marketSetupPath(seed.marketId, 'form'));
    const fix = page.getByTestId('phase-rail-fix');
    await expect(fix).toHaveText('Add a location', { timeout: 15000 });
    const open = page.getByTestId('phase-transition-applications');
    await expect(open).toBeDisabled();
    await expect(page.getByTestId('phase-rail-next-link')).toHaveCount(0);
    const [fixBox, openBox] = await Promise.all([fix.boundingBox(), open.boundingBox()]);
    expect(fixBox!.height).toBeCloseTo(openBox!.height, 0);
    expect(fixBox!.y).toBeCloseTo(openBox!.y, 0);
    await page.getByTestId('phase-rail').screenshot({ path: testInfo.outputPath('rail-fix.png') });

    await fix.click();

    await expect(page).toHaveURL(/\/setup$/);
    await expect(fix).toHaveCount(0);
    await expect(open).toBeDisabled();
  });

  test('a market with nothing refusing its step offers the step itself', async ({
    authenticatedPage: page,
  }) => {
    const seed = await seedPhaseMarket(page.request, APP_API, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });

    await page.goto(marketSetupPath(seed.marketId, 'form'));
    await expect(page.getByTestId('phase-transition-applications')).toBeEnabled({
      timeout: 15000,
    });
    await expect(page.getByTestId('phase-rail-fix')).toHaveCount(0);
  });
});
