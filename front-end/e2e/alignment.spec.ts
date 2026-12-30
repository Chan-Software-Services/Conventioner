import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import {
  ensureTestOrg,
  seedMarketWithVendors,
  seedPublishedMarketWithAssignments,
} from './helpers/seeds';
import type { Locator } from '@playwright/test';

const startsOf = (cells: Locator) =>
  cells.evaluateAll((nodes) =>
    nodes.map((node) => {
      const control = node.querySelector('input, select');
      if (control) {
        const align = getComputedStyle(control).textAlign;
        return ['left', 'start'].includes(align)
          ? Math.round(control.getBoundingClientRect().left)
          : `text ${align}`;
      }
      const range = document.createRange();
      range.selectNodeContents(node.querySelector('h3, .count-from-layout > span') ?? node);
      return Math.round(range.getBoundingClientRect().left);
    }),
  );

test.describe('Things meant to line up do', () => {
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

  test('a column of figures does not shift with its digits', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketScreenPath(marketId, 'vendors'));
    await expect(page.getByTestId('vendor-date-count').first()).toBeVisible({ timeout: 15000 });

    const counts = await page.getByTestId('vendor-date-count').evaluateAll((nodes) =>
      nodes.map((n) => ({
        text: (n.textContent ?? '').trim(),
        left: Math.round(n.getBoundingClientRect().left),
        numerals: getComputedStyle(n).fontVariantNumeric,
      })),
    );
    expect(counts.length, 'no vendor rows to measure').toBeGreaterThan(0);

    for (const c of counts) {
      expect(c.numerals, `"${c.text}" does not use fixed-width digits`).toContain('tabular-nums');
    }

    const varied = new Set(counts.map((c) => c.text)).size > 1;
    if (varied) {
      const distinct = [...new Set(counts.map((c) => c.left))];
      expect(distinct, `ragged column: ${JSON.stringify(counts)}`).toHaveLength(1);
    }
  });

  test("Section setup's total starts on its rows' left edge", async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketSetupPath(marketId, 'setup'));
    const row = page.getByTestId('setup-section-row-0');
    const total = page.getByTestId('setup-section-total');
    await expect(row).toBeVisible({ timeout: 15000 });

    const [r, t] = await Promise.all([row.boundingBox(), total.boundingBox()]);
    expect(Math.round(t!.x), 'the total is off its rows').toBe(Math.round(r!.x));
  });

  test("each setup table's headings stand over its values", async ({
    authenticatedPage: page,
    request,
  }) => {
    test.slow();
    const draft = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    for (const market of [marketId, draft.marketId]) {
      for (const width of [1920, 1000]) {
        await page.setViewportSize({ width, height: 1080 });
        await page.goto(marketSetupPath(market, 'setup'));

        for (const table of ['tier', 'location', 'section']) {
          const where = `${table} setup at ${width} on ${market === marketId ? 'a settled' : 'a draft'} market`;
          const row = page.getByTestId(`setup-${table}-row-0`);
          await expect(row).toBeVisible({ timeout: 15000 });

          const headings = await startsOf(
            page.getByTestId(`setup-${table}-headings`).locator('h3:not(:empty)'),
          );
          expect(await startsOf(row.getByTestId(`setup-${table}-cell`)), where).toEqual(headings);
        }

        if (market === draft.marketId) {
          const tierRow = page.getByTestId('setup-tier-row-0');
          const [r, h, n] = await Promise.all([
            tierRow.locator('h3').boundingBox(),
            tierRow.getByTestId('setup-tier-drag-handle').boundingBox(),
            tierRow.locator('input').boundingBox(),
          ]);
          expect(Math.abs(n!.y - r!.y), 'the rank and the name sit on two lines').toBeLessThan(0.5);
          expect(Math.round(h!.x + h!.width), 'the handle covers the rank').toBeLessThanOrEqual(
            Math.round(r!.x),
          );
        }
      }
    }
  });
});
