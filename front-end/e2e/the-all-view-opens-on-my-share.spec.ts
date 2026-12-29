import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { marketScreenPath } from './helpers/marketScreens';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { FollowUpDialog } from './pages/FollowUpDialog';

const PASSWORD = 'e2epassword123';
const ANA = 'e2e-share-ana@example.com';
const BEN = 'e2e-share-ben@example.com';
const CAL = 'e2e-share-cal@example.com';
const VENDORS = [1, 2, 3, 4, 5].map((n) => `share-${n}@moss.test`);
const [ANAS_FIRST, BENS_FIRST] = VENDORS;

const reviewerIn = (url: string) => new URL(url).searchParams.get('reviewer');

async function marketInReview(request: APIRequestContext, reviewers: string[]): Promise<string> {
  for (const email of [ANA, BEN, CAL]) ensureVerifiedUser(email, PASSWORD);
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const api = `${BACKEND_URL}/markets/${marketId}`;
  for (const vendor of VENDORS) seedApplicationWithStatus(marketId, 'open', vendor);
  for (const [email, role] of [
    [ANA, 'viewer'],
    [BEN, 'viewer'],
    [CAL, 'admin'],
  ] as const) {
    await grantMarketRole(request, marketId, { email, password: PASSWORD }, role);
  }
  const chosen = await request.put(`${api}/reviewers`, { data: { reviewers } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();
  return marketId;
}

test('a chosen reviewer lands on their share, and anyone’s is a filter away', async ({
  browser,
  request,
}) => {
  const marketId = await marketInReview(request, [ANA, BEN]);

  await withUser(browser, ANA, PASSWORD, async (page) => {
    const all = new ApplicationsAllPage(page);
    await page.goto(marketScreenPath(marketId, 'applications'));
    await expect(all.assignedTo.field).toHaveValue('Me');
    await expect(await all.openAssignedTo()).toHaveText(['Me', 'Anyone', BEN]);
    await all.assignedTo.field.press('Escape');
    await expect(all.count).toHaveText('3 of 5 applications');
    await expect(all.rowReviewers).toHaveText(['Reviewer: you', 'Reviewer: you', 'Reviewer: you']);

    await all.assignTo('Anyone');
    await expect.poll(() => reviewerIn(page.url())).toBe('anyone');
    await expect(all.count).toHaveText('5 applications');

    await all.assignTo(BEN);
    await expect.poll(() => reviewerIn(page.url())).toBe(BEN);
    await expect(all.count).toHaveText('2 of 5 applications');
    await expect(all.row(ANAS_FIRST)).toHaveCount(0);

    await all.open(BENS_FIRST);
    await expect(all.drawerDealtWarning).toHaveText(
      `This application is dealt to ${BEN}. If you decide it, its history will say you decided it for them.`,
    );
    await all.closeDrawer();

    await all.filter('undecided');
    await page.reload();
    await expect(all.assignedTo.field).toHaveValue(BEN);
    await expect(all.count).toHaveText('2 of 5 applications');

    await all.assignTo('Me');
    await expect(all.count).toHaveText('3 of 5 applications');
  });
});

test('a follow-up I own on another’s share is mine, under Me and with Mine', async ({
  browser,
  request,
}) => {
  const marketId = await marketInReview(request, [ANA, BEN]);

  await withUser(browser, ANA, PASSWORD, async (page) => {
    const all = new ApplicationsAllPage(page);
    await all.goto(marketId, BEN);
    await all.open(BENS_FIRST);
    await all.drawerButton('follow-up').click();
    const followUp = new FollowUpDialog(page);
    await expect(followUp.owner).toHaveValue(ANA);
    await followUp.confirm();
    await expect(all.statusOf(BENS_FIRST)).toHaveText('Needs follow-up');
    await all.closeDrawer();

    await all.assignTo('Me');
    await expect(all.count).toHaveText('4 of 5 applications');
    await expect(all.reviewerOf(BENS_FIRST)).toHaveText(`Reviewer: ${BEN}`);

    await all.open(BENS_FIRST);
    await expect(all.drawerReviewer).toBeVisible();
    await expect(all.drawerDealtWarning).toHaveCount(0);
    await all.closeDrawer();

    await all.mine.check();
    await expect(all.count).toHaveText('1 of 5 applications');
    await expect(all.rows).toHaveCount(1);
    await expect(all.row(BENS_FIRST)).toHaveCount(1);
  });

  await withUser(browser, CAL, PASSWORD, async (page) => {
    const all = new ApplicationsAllPage(page);
    await all.goto(marketId, ANA);
    await expect(all.count).toHaveText('4 of 5 applications');
    await expect(all.row(BENS_FIRST)).toHaveCount(1);
  });
});

test('an Admin who is not a reviewer opens on every application', async ({ browser, request }) => {
  const marketId = await marketInReview(request, [ANA, BEN]);

  await withUser(browser, CAL, PASSWORD, async (page) => {
    const all = new ApplicationsAllPage(page);
    await page.goto(marketScreenPath(marketId, 'applications'));
    await expect(all.assignedTo.field).toHaveValue('Anyone');
    await expect(await all.openAssignedTo()).toHaveText(['Anyone', ANA, BEN]);
    await all.assignedTo.field.press('Escape');
    await expect(all.count).toHaveText('5 applications');

    await all.assignTo(ANA);
    await expect(all.count).toHaveText('3 of 5 applications');
  });
});

test('a market with no reviewers chosen shows no filter, and every application', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await marketInReview(request, []);
  const all = new ApplicationsAllPage(page);
  await all.goto(marketId, ANA);

  await expect(all.rows).toHaveCount(5);
  await expect(all.count).toHaveText('5 applications');
  await expect(all.assignedTo.root).toHaveCount(0);
});
