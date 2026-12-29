import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { ensureTestOrg, seedPublishedMarketWithAssignments } from './helpers/seeds';
import type { Page } from '@playwright/test';

const STORED_SPELLING = /\b[a-z]+_[a-z_]+\b/;

test.describe('Screens say what they mean', () => {
  let marketId: string;
  let marketName: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
    marketName = seeded.marketName;
  });

  async function openTheSeededMarket(page: Page): Promise<void> {
    await page.goto('/login');
    await page.evaluate((user) => {
      localStorage.setItem('user', JSON.stringify(user));
    }, TEST_USER.email);
  }

  test('the form-lock banner says why in words', async ({ authenticatedPage: page }) => {
    await openTheSeededMarket(page);
    await page.goto(marketSetupPath(marketId, 'form'));
    await page.getByTestId('form-step-questions').click();

    const banner = page.getByTestId('form-builder-lock-banner');
    await expect(banner).toBeVisible({ timeout: 15000 });

    await expect(banner).toContainText('are fixed');
    await expect(banner).not.toContainText('market_days');
  });

  test('no market screen prints a value meant for the database', async ({
    authenticatedPage: page,
  }) => {
    await openTheSeededMarket(page);

    for (const [screen, url, ready] of [
      ['form builder', marketSetupPath(marketId, 'form'), 'form-builder-lock-banner'],
      ['tables', marketScreenPath(marketId, 'assignments'), 'tables-count-assigned'],
      ['attendance', marketScreenPath(marketId, 'attendance'), 'market-bar-title'],
    ] as const) {
      await page.goto(url);
      if (screen === 'form builder') await page.getByTestId('form-step-questions').click();
      await expect(page.getByTestId(ready)).toBeVisible({ timeout: 15000 });

      const stored = await page.evaluate((pattern) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(parent.tagName)) return NodeFilter.FILTER_REJECT;
            const style = getComputedStyle(parent);
            if (style.display === 'none' || style.visibility === 'hidden') {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          },
        });
        const found: string[] = [];
        const probe = new RegExp(pattern);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = (n.textContent ?? '').trim();
          if (!text || /https?:\/\//.test(text)) continue;
          if (probe.test(text)) found.push(text.slice(0, 80));
        }
        return found.slice(0, 5);
      }, STORED_SPELLING.source);
      expect(stored, `${screen} prints a stored spelling`).toEqual([]);
    }
  });

  test('every market screen names its market', async ({ authenticatedPage: page }) => {
    await openTheSeededMarket(page);

    for (const url of [
      marketScreenPath(marketId, 'assignments'),
      marketScreenPath(marketId, 'attendance'),
      marketScreenPath(marketId, 'vendors'),
    ]) {
      await page.goto(url);
      await expect(page.getByTestId('market-bar-title')).toContainText(marketName, {
        timeout: 15000,
      });
    }
  });
});
