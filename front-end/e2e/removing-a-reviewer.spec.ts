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
import { ReviewersPanel } from './pages/ReviewersPanel';
import { VendorsPage } from './pages/VendorsPage';
import { putVerdict } from './helpers/putVerdict';

const PASSWORD = 'e2epassword123';
const ANA = 'e2e-reviewers-ana@example.com';
const BEN = 'e2e-reviewers-ben@example.com';
const CAT = 'e2e-reviewers-cat@example.com';
const FOLLOW_UP = 'needs-a-word@moss.test';

test('a removed reviewer’s follow-up is handed to the reviewer it is dealt to', async ({
  authenticatedPage: page,
  request,
}) => {
  for (const email of [ANA, BEN, CAT]) ensureVerifiedUser(email, PASSWORD);
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const api = `${BACKEND_URL}/markets/${marketId}`;
  seedApplicationWithStatus(marketId, 'open', 'v1@moss.test');
  seedApplicationWithStatus(marketId, 'open', 'v2@moss.test');
  const followUp = seedApplicationWithStatus(marketId, 'open', FOLLOW_UP);
  for (const email of [ANA, BEN, CAT]) {
    await grantMarketRole(request, marketId, { email, password: PASSWORD }, 'editor');
  }
  const chosen = await request.put(`${api}/reviewers`, { data: { reviewers: [ANA, BEN, CAT] } });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();
  const marked = await putVerdict(request, BACKEND_URL, marketId, followUp, {
    status: 'needs_follow_up',
    ownerEmail: ANA,
  });
  expect(marked.ok(), await marked.text()).toBeTruthy();

  const all = new ApplicationsAllPage(page);
  const reviewers = new ReviewersPanel(page);
  await all.goto(marketId);
  await expect(all.ownerOf(FOLLOW_UP)).toHaveText(`Followed up by ${ANA}`);

  await reviewers.takeOff(ANA);
  await reviewers.submit();

  await expect(reviewers.line).toHaveText(`2 reviewers: ${BEN} and ${CAT}`);
  await expect(all.ownerOf(FOLLOW_UP)).toHaveText(`Followed up by ${BEN}`);

  const vendors = new VendorsPage(page);
  await page.goto(
    `${marketScreenPath(marketId, 'vendors')}?vendor=${encodeURIComponent(FOLLOW_UP)}&vendorTab=history`,
  );
  await expect(vendors.detailHistorySentences.first()).toHaveText(
    `${TEST_USER.email} dealt the follow-up from ${ANA} to ${BEN}`,
  );
});
