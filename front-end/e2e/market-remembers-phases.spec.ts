import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketSetupPath } from './helpers/marketScreens';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';

async function transition(request: APIRequestContext, marketId: string, toPhase: string) {
  const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase },
  });
  expect(res.ok(), `to ${toPhase}: ${await res.text()}`).toBeTruthy();
}

test('a market archived after its market days says it ran, though nobody checked in', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await transition(request, marketId, 'archived');

  await page.goto(marketSetupPath(marketId, 'setup'));
  const frozen = page.getByTestId('phase-rail-frozen');
  await expect(frozen).toContainText('It was published and ran its market days.', {
    timeout: 15000,
  });
  await expect(page.locator('[data-phase="market_days"]')).toHaveAttribute('data-state', 'done');
});

test('a market that opened applications says so, though it went back to draft', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transition(request, marketId, 'applications');
  await transition(request, marketId, 'draft');
  await transition(request, marketId, 'archived');

  await page.goto(marketSetupPath(marketId, 'setup'));
  const frozen = page.getByTestId('phase-rail-frozen');
  await expect(frozen).toContainText('It opened applications but never allocated tables.', {
    timeout: 15000,
  });
  await expect(page.locator('[data-phase="applications"]')).toHaveAttribute('data-state', 'done');
  await expect(page.locator('[data-phase="assignment"]')).toHaveAttribute('data-state', 'frozen');
});
