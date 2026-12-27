import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath, oneByOnePath } from './helpers/marketScreens';
import { SEED_MARKET_DATE, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';

async function archive(request: APIRequestContext, marketId: string) {
  const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase: 'archived' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

test('an archived market that ran is shown as a record, with nothing to change', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await archive(request, marketId);

  await page.goto(marketSetupPath(marketId, 'setup'));
  await expect(page.getByTestId('phase-rail-frozen')).toContainText('archived', { timeout: 15000 });
  await expect(page.getByTestId('market-read-only')).toHaveCount(0);
  const dates = page.getByTestId('plan-card-dates').getByRole('button');
  await expect(dates.first()).toBeDisabled();
  const read = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { planRevision } = ((await read.json()) as { market: { planRevision: number } }).market;
  const plan = await request.put(`${BACKEND_URL}/markets/${marketId}/plan`, {
    data: { setupObject: { marketDates: [{ date: SEED_MARKET_DATE }] }, planRevision },
  });
  expect(plan.status()).toBe(403);

  await page.goto(marketScreenPath(marketId, 'assignments'));
  await expect(page.getByTestId('tables-seat-occupied').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('button.seat-button')).toHaveCount(0);
  await expect(page.getByText('Assign someone')).toHaveCount(0);

  await page.goto(
    `${marketScreenPath(marketId, 'vendors')}?vendor=alice@example.com&vendorTab=assignments`,
  );
  await expect(page.getByTestId('vendors-detail-panel')).toContainText('A 1', { timeout: 15000 });
  await expect(page.getByTestId('vendor-date-card-place-link')).toHaveCount(0);

  await page.goto(oneByOnePath(marketId));
  await page.getByTestId('app-monitor-decided-open').click();
  await expect(page.getByTestId('app-monitor-decided-row').first()).toBeVisible();
  await expect(page.getByTestId('app-monitor-decided-approve-button')).toHaveCount(0);
  await expect(page.getByTestId('app-monitor-decided-reject-button')).toHaveCount(0);

  await expect(page.getByTestId('market-bar-tab-attendance')).toBeVisible();
});

test('an archived market that never ran says it has no attendance', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await archive(request, marketId);

  await page.goto(marketSetupPath(marketId, 'setup'));
  await page.getByTestId('market-bar-tab-attendance').click();
  await expect(page.getByTestId('market-tab-note')).toHaveText(
    'This market was archived without being published, so nobody checked in.',
  );
});
