import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketSetupPath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { mongoEval } from './helpers/mongo';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import type { Page } from '@playwright/test';

const ALLOCATING =
  'The automatic rejections are closed while tables are allocated. To change a rule, choose Back to review under More… on the phase rail; tables are then allocated again.';
const PUBLISHED =
  'The automatic rejections closed when results were published. To change who has a table, place or free a seat on Assignments.';
const WENT_LIVE =
  'The automatic rejections closed when the market went live. To change who has a table, place or free a seat on Assignments.';

async function saysNoClosedLine(page: Page, marketId: string) {
  await page.goto(marketSetupPath(marketId, 'applications'));
  await expect(page.getByTestId('applications-all-list')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('applications-toolbar')).toBeVisible();
  await expect(page.getByTestId('market-setup-applications-condition')).toHaveCount(0);
  await expect(page.getByTestId('reviewers')).toHaveCount(0);
  await page.getByTestId('applications-view-one').click();
  await expect(page.getByTestId('app-monitor-panel')).toBeVisible();
  await expect(page.getByTestId('market-setup-applications-condition')).toHaveCount(0);
  await expect(page.getByTestId('reviewers')).toHaveCount(0);
}

async function rulesLine(page: Page, marketId: string) {
  await page.goto(marketSetupPath(marketId, 'form'));
  await page.getByTestId('form-step-review').click();
  return page.getByTestId('rejection-rules-locked');
}

test('in Assignment, the tab says no closed line and the automatic rejections say why', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
  });

  await saysNoClosedLine(page, seed.marketId);
  await expect(await rulesLine(page, seed.marketId)).toHaveText(ALLOCATING);
});

test('once results are published, the tab says no closed line and the rules say to place a seat', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedAssignedMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
  });
  const published = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/publish-results`);
  expect(published.ok(), await published.text()).toBe(true);

  await saysNoClosedLine(page, seed.marketId);
  await expect(await rulesLine(page, seed.marketId)).toHaveText(PUBLISHED);
});

test('on a Google Form market that went live before it could publish, the tab says no closed line and the rules say they closed then', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  mongoEval(
    `db.markets.updateOne({id: ${JSON.stringify(seed.marketId)}}, {$unset: {resultsPublished: '', 'assignmentObject.publishedRevision': ''}})`,
  );

  await saysNoClosedLine(page, seed.marketId);
  await expect(await rulesLine(page, seed.marketId)).toHaveText(WENT_LIVE);
});
