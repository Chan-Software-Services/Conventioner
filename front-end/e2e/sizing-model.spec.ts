import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { ensureTestOrg, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import type { Page } from '@playwright/test';

async function tokens(page: Page): Promise<{ workspace: number; list: number }> {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      workspace: parseFloat(root.getPropertyValue('--workspace-max')),
      list: parseFloat(root.getPropertyValue('--list-max')),
    };
  });
}

async function contentWidth(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));
}

test.describe('Every organizer screen sizes itself the same way', () => {
  let marketId: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  async function openTheSeededMarket(page: Page): Promise<void> {
    await page.goto('/login');
    await page.evaluate((user) => {
      localStorage.setItem('user', JSON.stringify(user));
    }, TEST_USER.email);
  }

  test('there are two widths, and each screen uses one of them', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openTheSeededMarket(page);
    const { workspace, list } = await tokens(page);
    expect(workspace, '--workspace-max is not defined').toBeGreaterThan(0);
    expect(list, '--list-max is not defined').toBeGreaterThan(0);

    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('setup-dates-date-display-0')).toBeVisible({ timeout: 15000 });
    expect(await contentWidth(page, '[data-testid="market-frame-card"]')).toBe(workspace);

    await page.goto(marketScreenPath(marketId, 'assignments'));
    await expect(page.getByTestId('tables-count-assigned')).toBeVisible({ timeout: 15000 });
    expect(await contentWidth(page, '[data-testid="market-frame-card"]')).toBe(workspace);

    await page.goto('/markets');
    await expect(page.getByTestId('markets-create-button')).toBeVisible({ timeout: 15000 });
    expect(await contentWidth(page, '.markets-view')).toBe(list);
  });

  test('no screen caps its own height, and the page is what scrolls', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openTheSeededMarket(page);

    const measure = async () =>
      await page.evaluate(() => {
        const de = document.documentElement;
        const boxed = Array.from(document.querySelectorAll('*'))
          .filter((el) => {
            const style = getComputedStyle(el);
            return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 24;
          })
          .map(
            (el) =>
              `${el.className.toString().split(' ')[0] || el.tagName} hides ${el.scrollHeight - el.clientHeight}px`,
          );
        return { pageScrolls: de.scrollHeight > de.clientHeight, boxed };
      });

    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('setup-dates-date-display-0')).toBeVisible({ timeout: 15000 });
    expect((await measure()).boxed, 'the plan is hiding its content inside a box').toEqual([]);

    await page.goto(marketSetupPath(marketId, 'settings'));
    await expect(page.getByTestId('assignment-rules-settled')).toBeVisible({ timeout: 15000 });
    expect(
      (await measure()).boxed,
      'the assignment surface is hiding its content inside a box',
    ).toEqual([]);

    await page.setViewportSize({ width: 1920, height: 400 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('setup-dates-date-display-0')).toBeVisible({ timeout: 15000 });
    const short = await measure();
    expect(short.pageScrolls, 'the page does not scroll, so something else must be').toBe(true);
    expect(
      short.boxed,
      'a screen is hiding its content inside a box when the window is short',
    ).toEqual([]);
  });

  test('a surface shorter than the window starts at the top, not in the middle', async ({
    authenticatedPage: page,
    request,
  }) => {
    const draft = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/login');

    const gapUnderAppBar = async () =>
      page.evaluate(() => {
        const appBar = document.querySelector('.app-container > header') as HTMLElement;
        const card = document.querySelector('[data-testid="market-frame-card"]') as HTMLElement;
        return Math.round(card.getBoundingClientRect().top - appBar.getBoundingClientRect().bottom);
      });

    for (const tab of ['applications', 'setup', 'form', 'settings']) {
      await page.goto(marketSetupPath(draft.marketId, tab));
      await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
      expect(await gapUnderAppBar(), `the ${tab} tab is not at the top`).toBe(0);
    }
  });

  test('no control on the plan is narrower than its own longest value', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openTheSeededMarket(page);
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('setup-dates-date-display-0')).toBeVisible({ timeout: 15000 });

    const truncated = await page.evaluate(() => {
      const measure = document.createElement('canvas').getContext('2d');
      if (!measure) return [];
      return Array.from(document.querySelectorAll('select'))
        .map((select) => {
          const style = getComputedStyle(select);
          measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const label = select.options[select.selectedIndex]?.text ?? '';
          const needed = measure.measureText(label).width;
          const room =
            select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return needed > room
            ? `"${label}" needs ${Math.round(needed)}px, has ${Math.round(room)}px`
            : '';
        })
        .filter(Boolean);
    });

    expect(truncated).toEqual([]);
  });
});
