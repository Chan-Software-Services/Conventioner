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
const BEN = 'e2e-reviewers-ben@example.com';
const VENDOR = 'decided-for-ana@moss.test';

test('a verdict on another reviewer’s application names both people', async ({
  authenticatedPage: page,
  request,
}) => {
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
  seedApplicationWithStatus(marketId, 'open', VENDOR);
  seedApplicationWithStatus(marketId, 'open', 'for-ben@moss.test');
  for (const email of [ANA, BEN]) {
    await grantMarketRole(request, marketId, { email, password: PASSWORD }, 'editor');
  }
  const chosen = await request.put(`${api}/reviewers`, { data: { reviewers: [ANA, BEN] } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();

  const all = new ApplicationsAllPage(page);
  await all.goto(marketId);
  await all.open(VENDOR);
  await all.drawerButton('approve').click();
  await expect(all.statusOf(VENDOR)).toHaveText('Approved');

  const vendors = new VendorsPage(page);
  await page.goto(
    `${marketScreenPath(marketId, 'vendors')}?vendor=${encodeURIComponent(VENDOR)}&vendorTab=history`,
  );
  await expect(vendors.detailHistorySentences).toHaveText([
    `${TEST_USER.email} set ${VENDOR} to Approved, dealt to ${ANA}`,
    `${TEST_USER.email} dealt the application to ${ANA}`,
  ]);
});
