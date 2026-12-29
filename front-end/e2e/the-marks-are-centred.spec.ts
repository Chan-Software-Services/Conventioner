import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import type { Locator } from '@playwright/test';

async function dotOffset(dot: Locator): Promise<number> {
  return dot.evaluate((mark) => {
    const el = mark.parentElement!;
    const dot = mark.getBoundingClientRect();
    const style = getComputedStyle(el);
    const baselineProbe = document.createElement('span');
    baselineProbe.style.display = 'inline-block';
    el.insertBefore(baselineProbe, el.firstChild);
    const baseline = baselineProbe.getBoundingClientRect().bottom;
    baselineProbe.remove();
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const cap = ctx.measureText('H').actualBoundingBoxAscent;
    return dot.top + dot.height / 2 - (baseline - cap / 2);
  });
}

test('the current dot sits on the middle of its label, on the bar and on the pages', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(marketScreenPath(seed.marketId, 'assignments'));
  await page.evaluate(() => document.fonts.ready);

  const tabDot = page.getByTestId('market-bar-current-dot');
  const pageDot = page.getByTestId('market-pages-current-dot');
  await expect(tabDot).toHaveCount(1, { timeout: 10000 });
  await expect(pageDot).toHaveCount(1);
  expect(Math.abs(await dotOffset(tabDot)), 'the bar tab').toBeLessThanOrEqual(0.5);
  expect(Math.abs(await dotOffset(pageDot)), 'the page link').toBeLessThanOrEqual(0.5);
});

test('the month arrows sit in the middle of their buttons', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await page.goto(marketSetupPath(seed.marketId, 'setup'));
  for (const id of ['setup-dates-prev-month', 'setup-dates-next-month']) {
    const button = page.getByTestId(id);
    await expect(button).toBeVisible({ timeout: 10000 });
    const { dx, dy, inkWidth } = await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const ink = el.querySelector('svg')!.getBoundingClientRect();
      return {
        dx: ink.left + ink.width / 2 - (box.left + box.width / 2),
        dy: ink.top + ink.height / 2 - (box.top + box.height / 2),
        inkWidth: ink.width,
      };
    });
    expect(Math.abs(dx), `${id} across`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(dy), `${id} down`).toBeLessThanOrEqual(0.5);
    expect(inkWidth, `${id} reads beside the month`).toBeGreaterThanOrEqual(12);
  }
});
