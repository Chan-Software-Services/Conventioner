import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { oneByOnePath } from './helpers/marketScreens';
import { mongoEval } from './helpers/mongo';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';

const PASSWORD = 'e2epassword123';
const ANA = 'e2e-stranded-ana@example.com';
const BEN = 'e2e-stranded-ben@example.com';
const [FIRST, SECOND] = [1, 2].map((n) => `stranded-${n}@moss.test`);

async function stranded(request: APIRequestContext, reviewers: string[]): Promise<string> {
  for (const email of [ANA, BEN]) ensureVerifiedUser(email, PASSWORD);
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const api = `${BACKEND_URL}/markets/${marketId}`;
  for (const email of [ANA, BEN]) {
    await grantMarketRole(request, marketId, { email, password: PASSWORD }, 'viewer');
  }
  const chosen = await request.put(`${api}/reviewers`, { data: { reviewers } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();

  const ids = [FIRST, SECOND].map((vendor) => seedApplicationWithStatus(marketId, 'open', vendor));
  for (const [id, vendor] of [
    [ids[0], FIRST],
    [ids[1], SECOND],
  ]) {
    mongoEval(
      `db.applications.updateOne({id: ${JSON.stringify(id)}}, ` +
        `{$set: {arriving: {actor: ${JSON.stringify(vendor)}, action: "apply"}}})`,
    );
  }
  const ranOut = new Date(Date.now() - 60_000).toISOString().replace('Z', '+00:00');
  mongoEval(
    `db.markets.updateOne({id: ${JSON.stringify(marketId)}}, ` +
      `{$set: {"reviewTeam.dealing": {by: "a-deal-the-host-ended", until: "${ranOut}"}}})`,
  );
  return marketId;
}

test("a chosen reviewer's next card deals the applications a dead deal left waiting", async ({
  browser,
  request,
}) => {
  const marketId = await stranded(request, [ANA, BEN]);

  await withUser(browser, BEN, PASSWORD, async (page) => {
    const monitor = new ApplicationMonitorPage(page);
    await page.goto(oneByOnePath(marketId));
    await monitor.waitForLoaded();

    await expect(monitor.email).toHaveText(SECOND);
    await expect(monitor.progress).toHaveText('1 of 1 in your share');
    await expect(monitor.dealtWarning).toHaveCount(0);
    await expect(monitor.shareDone).toHaveCount(0);
  });

  const stored = JSON.parse(
    mongoEval(
      `JSON.stringify(db.applications.find({market_id: ${JSON.stringify(marketId)}}, ` +
        `{_id: 0, applicant_email: 1, "reviewer.email": 1, arriving: 1}).sort({submitted_at: 1}).toArray())`,
    ),
  );
  expect(stored).toEqual([
    { applicant_email: FIRST, reviewer: { email: ANA } },
    { applicant_email: SECOND, reviewer: { email: BEN } },
  ]);
  const dealt = JSON.parse(
    mongoEval(
      `JSON.stringify(db.history.find({market_id: ${JSON.stringify(marketId)}, kind: "dealt", ` +
        `"detail.cause": "arrived"}, {_id: 0, actor: 1, action: 1}).sort({actor: 1}).toArray())`,
    ),
  );
  expect(dealt).toEqual([
    { actor: FIRST, action: 'apply' },
    { actor: SECOND, action: 'apply' },
  ]);
});

test('the share counts every application the next card dealt, not only the card', async ({
  browser,
  request,
}) => {
  const marketId = await stranded(request, [BEN]);

  await withUser(browser, BEN, PASSWORD, async (page) => {
    const monitor = new ApplicationMonitorPage(page);
    await page.goto(oneByOnePath(marketId));
    await monitor.waitForLoaded();

    await expect(monitor.email).toHaveText(FIRST);
    await expect(monitor.progress).toHaveText('1 of 2 in your share');
  });
});
