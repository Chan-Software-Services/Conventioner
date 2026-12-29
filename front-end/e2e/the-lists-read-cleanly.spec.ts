import type { Locator } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import { savePlan } from './helpers/savePlan';
import { MarketsPage } from './pages/MarketsPage';
import { OrganizationsPage } from './pages/OrganizationsPage';

test.use({ viewport: { width: 1440, height: 900 } });

const PLAN = {
  priority: [],
  marketDates: [{ date: '2026-10-03' }, { date: '2026-10-10' }],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
};

async function lineCount(name: Locator): Promise<number> {
  return name.evaluate((el) => {
    const style = getComputedStyle(el);
    return Math.round(el.getBoundingClientRect().height / parseFloat(style.lineHeight));
  });
}

test('a market on two separate days names both, and its name keeps to one line', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  await savePlan(request, BACKEND_URL, TEST_USER.email, market.marketId, PLAN);
  const long = `${market.marketName} Harbour Night Market of Handmade Goods`;
  const rename = await request.put(`${BACKEND_URL}/markets/${market.marketId}/name`, {
    data: { name: long },
  });
  expect(rename.ok(), await rename.text()).toBeTruthy();

  const markets = new MarketsPage(page);
  await markets.goto();
  await markets.narrowTo(market.marketName);
  const card = markets.card(market.marketName);
  await expect(card).toHaveCount(1);

  await expect(card).toContainText('Oct 3 and 10, 2026');
  const name = card.getByTestId('market-card-name');
  expect(await lineCount(name)).toBe(1);
  await expect(name).toHaveAttribute('title', long);
});

test('an organization name keeps to one line, and Manage is one button on both lists', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const stamp = String(Date.now());
  const orgName = `Pier Collective Society of Independent Makers ${stamp}`;
  for (const name of [orgName, `Pier ${stamp}`]) {
    const created = await request.post(`${BACKEND_URL}/organizations`, { data: { name } });
    expect(created.ok(), await created.text()).toBeTruthy();
  }

  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  const cards = await orgs.findCard(stamp);
  await expect(cards).toHaveCount(2);
  const org = cards.filter({ hasText: orgName });
  const orgTitle = org.locator('h2');
  await expect(orgTitle).toHaveAttribute('title', orgName);
  expect(await lineCount(orgTitle)).toBe(1);
  const heights = await cards.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().height)),
  );
  expect(new Set(heights).size, `card heights ${heights.join(', ')}`).toBe(1);

  const look = (button: Locator) =>
    button.evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.backgroundColor, s.color, s.borderColor, s.height, s.fontSize].join(' ');
    });
  const onOrganizations = await look(org.getByTestId('organizations-manage-button'));

  const markets = new MarketsPage(page);
  await markets.goto();
  await markets.narrowTo(market.marketName);
  const onMarkets = await look(
    markets.card(market.marketName).getByTestId('market-card-manage-button'),
  );
  expect(onOrganizations).toBe(onMarkets);
});
