import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { ensureTestOrg, seedPublishedMarketWithAssignments } from './helpers/seeds';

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
});
