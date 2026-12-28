import { test, expect, TEST_USER, BACKEND_URL, MarketSetupPage } from './fixtures';
import { planSetupObject, seedApplicantMarket } from './helpers/seedApplicantMarket';
import { marketSetupPath } from './helpers/marketScreens';
import { upcomingSaturday } from './helpers/upcoming';

const PLAN_WRITE = /\/markets\/[^/]+\/plan$/;

interface StoredPlan {
  marketDates: { date: string }[];
  sections: { name: string }[];
}

test('a plan save from a tab opened before another saved is refused, and shows what that one saved', async ({
  authenticatedPage: pageA,
  request,
}) => {
  const held = upcomingSaturday(0);
  const added = upcomingSaturday(1);
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { draft: true, setupObject: planSetupObject([held]) },
  );
  const pageB = await pageA.context().newPage();
  const setupA = new MarketSetupPage(pageA);
  const setupB = new MarketSetupPage(pageB);
  await pageB.goto(marketSetupPath(marketId));
  await expect(setupB.getSectionNameInput(1)).toHaveValue('Garden');

  await pageA.goto(marketSetupPath(marketId));
  await setupA.addMarketDate(added);
  await expect(setupA.planSaved).toBeVisible();

  const refusal = pageB.waitForResponse(
    (res) => res.request().method() === 'PUT' && PLAN_WRITE.test(res.url()),
  );
  await setupB.getSectionNameInput(1).fill('Courtyard');
  expect((await refusal).status()).toBe(409);

  await expect(setupB.planRefused).toContainText(
    'This market changed while you were working on it, so your change was not saved. ' +
      'Reload to see the latest, then make your change again.',
  );
  await expect(setupB.planSaved).toHaveCount(0);
  await expect(setupB.dateDay(added)).toHaveAttribute('aria-pressed', 'true');
  await expect(setupB.getSectionNameInput(1)).toHaveValue('Garden');

  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { market } = (await res.json()) as { market: { setupObject: StoredPlan } };
  expect(market.setupObject.marketDates.map((d) => d.date)).toEqual([held, added]);
  expect(market.setupObject.sections.map((s) => s.name)).toEqual(['Main Hall', 'Garden']);
  await pageB.close();
});
