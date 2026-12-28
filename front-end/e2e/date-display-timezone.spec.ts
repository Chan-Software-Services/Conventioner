import { test, expect, APP_API, TEST_USER } from './fixtures';
import { savePlan } from './helpers/savePlan';
import { marketSetupPath } from './helpers/marketScreens';
import { ensureTestOrg, loginViaApi } from './helpers/seeds';
import type { APIRequestContext } from '@playwright/test';

const MARKET_DATE = '2026-07-31';
const EXPECTED_LABEL = 'Friday, July 31, 2026';
const TIMEZONES = ['Pacific/Honolulu', 'Asia/Tokyo'];

async function seedMarketWithDate(request: APIRequestContext): Promise<Record<string, unknown>> {
  await loginViaApi(request, APP_API, TEST_USER.email, TEST_USER.password);
  const orgId = await ensureTestOrg(request, APP_API, TEST_USER.email, TEST_USER.password);

  const headers = {
    'Content-Type': 'application/json',
  };
  const createRes = await request.post(`${APP_API}/markets`, {
    headers,
    data: {
      name: `Date TZ E2E ${Date.now()}`,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  const setupObject = {
    priority: [],
    marketDates: [{ date: MARKET_DATE }],
    tiers: [],
    locations: [],
    sections: [],
    assignmentOptions: {
      maxAssignmentsPerVendor: null,
      maxHalfTableProportionPerSection: null,
    },
  };
  await savePlan(request, APP_API, TEST_USER.email, marketId, setupObject);
  const updatedRes = await request.get(`${APP_API}/markets/${marketId}`);
  return ((await updatedRes.json()) as { market: Record<string, unknown> }).market;
}

for (const timezoneId of TIMEZONES) {
  test.describe(`market date rendering in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`stored ${MARKET_DATE} renders as ${EXPECTED_LABEL}`, async ({ page }, testInfo) => {
      const market = await seedMarketWithDate(page.request);

      await page.goto('/login');
      await page.evaluate((user) => {
        localStorage.setItem('user', JSON.stringify(user));
      }, TEST_USER.email);
      await page.goto(marketSetupPath(String(market.id), 'setup'));

      const dateLabel = page.getByTestId('setup-dates-date-display-0');
      await expect(dateLabel).toBeVisible({ timeout: 10000 });
      await expect(dateLabel).toHaveAttribute('title', EXPECTED_LABEL);
      await expect(dateLabel).toContainText('Fri 31');
      await expect(page.getByTestId('setup-dates-month-name')).toHaveText(['July 2026']);

      await page.screenshot({
        path: testInfo.outputPath(`market-dates-${timezoneId.replace('/', '_')}.png`),
        fullPage: true,
      });
    });

    test('the calendar names the same month and stores the same day everywhere', async ({
      page,
    }) => {
      const market = await seedMarketWithDate(page.request);
      await page.goto('/login');
      await page.evaluate((user) => {
        localStorage.setItem('user', JSON.stringify(user));
      }, TEST_USER.email);
      await page.goto(marketSetupPath(String(market.id), 'setup'));

      const month = page.getByTestId('setup-dates-month');
      await expect(month).toBeVisible({ timeout: 15000 });
      await expect(month).toHaveText('July 2026');

      await expect(page.getByTestId('setup-dates-day-2026-07-01')).toBeVisible();
      await expect(page.getByTestId('setup-dates-day-2026-07-31')).toBeVisible();
      await expect(page.getByTestId('setup-dates-day-2099-08-01')).toHaveCount(0);

      await page.getByTestId('setup-dates-next-month').click();
      await expect(month).toHaveText('August 2026');
      await page.getByTestId('setup-dates-prev-month').click();
      await expect(month).toHaveText('July 2026');

      await page.getByTestId('setup-dates-day-2026-07-01').click();
      await expect(page.getByTestId('setup-dates-date-display-0')).toHaveAttribute(
        'title',
        'Wednesday, July 1, 2026',
      );
    });
  });
}
