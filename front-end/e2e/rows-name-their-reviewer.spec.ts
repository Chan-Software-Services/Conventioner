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
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { VendorsPage } from './pages/VendorsPage';

const PASSWORD = 'e2epassword123';
const ANA = 'e2e-reviewers-ana@example.com';
const VENDORS = [1, 2, 3, 4, 5].map((n) => `dealt-row-${n}@moss.test`);
const [ANAS_FIRST, MY_FIRST, ANAS_SECOND, MY_SECOND] = VENDORS;

async function reviewedByTheOwnerAndAna(request: APIRequestContext): Promise<string> {
  ensureVerifiedUser(ANA, PASSWORD);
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
  await grantMarketRole(request, marketId, { email: ANA, password: PASSWORD }, 'viewer');
  const chosen = await request.put(`${api}/reviewers`, {
    data: { reviewers: [ANA, TEST_USER.email] },
  });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();
  return marketId;
}

test.describe('rows name their reviewer', () => {
  test('a reviewer decides another’s application after the drawer’s warning', async ({
    authenticatedPage: page,
    request,
  }) => {
    const marketId = await reviewedByTheOwnerAndAna(request);
    const all = new ApplicationsAllPage(page);
    await all.goto(marketId, 'anyone');

    await expect(all.reviewerOf(ANAS_FIRST)).toHaveText(`Reviewer: ${ANA}`);
    await expect(all.reviewerOf(MY_FIRST)).toHaveText('Reviewer: you');

    await all.open(MY_FIRST);
    await expect(all.drawerReviewer).toHaveText('Reviewer: you');
    await expect(all.drawerDealtWarning).toHaveCount(0);
    await page.getByTestId('vendors-detail-close').click();

    await all.open(ANAS_FIRST);
    await expect(all.drawerReviewer).toHaveText(`Reviewer: ${ANA}`);
    await expect(all.drawerDealtWarning).toHaveText(
      `This application is dealt to ${ANA}. If you decide it, its history will say you decided it for them.`,
    );
    await all.drawerButton('approve').click();
    await expect(all.statusOf(ANAS_FIRST)).toHaveText('Approved');
    await expect(all.drawerDealtWarning).toHaveCount(0);
    await expect(all.reviewerOf(ANAS_FIRST)).toHaveText(`Reviewer: ${ANA}`);

    const vendors = new VendorsPage(page);
    await page.goto(
      `${marketScreenPath(marketId, 'vendors')}?vendor=${encodeURIComponent(ANAS_FIRST)}&vendorTab=history`,
    );
    await expect(vendors.detailHistorySentences).toHaveText([
      `${TEST_USER.email} set ${ANAS_FIRST} to Approved, dealt to ${ANA}`,
      `${TEST_USER.email} dealt the application to ${ANA}`,
    ]);
  });

  test('a selection reaching another’s application says so in its confirmation', async ({
    authenticatedPage: page,
    request,
  }) => {
    const marketId = await reviewedByTheOwnerAndAna(request);
    const all = new ApplicationsAllPage(page);
    await all.goto(marketId, 'anyone');

    await all.tickOf(MY_FIRST).check();
    await all.tickOf(MY_SECOND).check();
    await all.decideSelection('approve');
    await expect(all.confirmWindow).toBeVisible();
    await expect(all.confirmDealt).toHaveCount(0);
    await page.getByTestId('applications-all-confirm-cancel-button').click();

    await all.tickOf(ANAS_SECOND).check();
    await all.decideSelection('approve');
    await expect(all.confirmDealt).toHaveText(
      '1 of them is dealt to another reviewer; its history will say you decided it.',
    );
    await all.confirmButton.click();
    await expect(all.result).toContainText('3 applications approved');
    for (const vendor of [MY_FIRST, MY_SECOND, ANAS_SECOND]) {
      await expect(all.statusOf(vendor)).toHaveText('Approved');
    }
  });
});
