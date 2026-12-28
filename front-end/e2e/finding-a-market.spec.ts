import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, LoginPage } from './fixtures';
import { approveOrganization } from './helpers/approveOrganization';
import { loginViaApi } from './helpers/seeds';
import { decideReviewSetup } from './helpers/decideReviewSetup';
import { savePlan } from './helpers/savePlan';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { transitionMarket } from './helpers/seedPhaseMarket';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { MarketsPage } from './pages/MarketsPage';

const RUN = Date.now();
const USER = { email: `e2e-finder-${RUN}@example.com`, password: 'FinderPass123!' };

function dayFromToday(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function plan(dates: string[]) {
  return {
    priority: [],
    marketDates: dates.map((date) => ({ date })),
    tiers: [{ id: 1, name: 'Standard' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      {
        name: 'Hall',
        location: { name: 'Main Hall' },
        tier: { id: 1, name: 'Standard' },
        count: 4,
      },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
  };
}

const headers = { 'Content-Type': 'application/json' };

async function createOrg(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.post(`${BACKEND_URL}/organizations`, { headers, data: { name } });
  expect(res.ok(), await res.text()).toBe(true);
  const { organization_id: organizationId } = (await res.json()) as { organization_id: string };
  await approveOrganization(organizationId);
  return organizationId;
}

async function createMarket(
  request: APIRequestContext,
  organizationId: string,
  name: string,
  dates: string[],
): Promise<string> {
  const { marketId } = await seedDraftMarket(request, BACKEND_URL, USER.email, USER.password, {
    name,
    organizationId,
    intakeMode: 'form',
  });
  await savePlan(request, BACKEND_URL, USER.email, marketId, plan(dates));
  return marketId;
}

const TEST_FAIR = `Test Fair ${RUN}`;
const CAFE = `Café Latest ${RUN}`;
const WINTER = `Winter Market ${RUN}`;
const ATTIC = `Attic Sale ${RUN}`;
const SPARES = Array.from({ length: 9 }, (_, i) => `Spare ${i + 1} ${RUN}`);
const ALL = [TEST_FAIR, CAFE, WINTER, ATTIC, ...SPARES];

test.describe('Finding a market', () => {
  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(USER.email, USER.password);
    await loginViaApi(request, BACKEND_URL, USER.email, USER.password);
    const orgA = await createOrg(request, `Finder North ${RUN}`);
    const orgB = await createOrg(request, `Finder South ${RUN}`);
    await createOrg(request, `Finder Empty ${RUN}`);
    const spare = await createOrg(request, `Finder Spare ${RUN}`);
    for (const name of SPARES) await createMarket(request, spare, name, []);

    await createMarket(request, orgA, TEST_FAIR, [dayFromToday(10)]);
    const cafe = await createMarket(request, orgA, CAFE, [dayFromToday(40)]);
    const winter = await createMarket(request, orgB, WINTER, [dayFromToday(-60)]);
    await createMarket(request, orgA, ATTIC, []);

    await decideReviewSetup(request, BACKEND_URL, cafe);
    await transitionMarket(request, BACKEND_URL, USER.email, cafe, 'applications');
    await transitionMarket(request, BACKEND_URL, USER.email, winter, 'archived');
  });

  test.beforeEach(async ({ page }) => {
    const login = new LoginPage(page);
    await login.login(USER.email, USER.password);
    await login.waitForMarkets();
  });

  test('search narrows as it is typed, and composes with filters and sort', async ({ page }) => {
    const markets = new MarketsPage(page);
    await markets.goto();

    await markets.expectNames(ALL);
    await expect(markets.resultCount).toHaveText('13 markets');

    await markets.searchInput.pressSequentially('te');
    await markets.expectNames([TEST_FAIR, CAFE, WINTER]);
    await markets.searchInput.pressSequentially('s');
    await markets.expectNames([TEST_FAIR, CAFE]);
    await expect(markets.resultCount).toHaveText('2 of 13 markets');
    await expect(page).toHaveURL(/[?&]q=tes(&|$)/);

    await markets.searchInput.fill('CAFE');
    await markets.expectNames([CAFE]);
    await markets.searchInput.fill('');
    await markets.expectNames(ALL);

    await markets.orgSelect.selectOption({ label: `Finder Empty ${RUN}` });
    await markets.phaseToggle('draft').click();
    await markets.searchInput.fill('fair');
    await expect(markets.noMatch).toContainText('No markets match these filters');
    await markets.clearFiltersButton.click();
    await markets.expectNames(ALL);
    await expect(markets.orgSelect).toHaveValue('');
    await expect(markets.searchInput).toHaveValue('');
    await expect(markets.pressedPhases).toHaveCount(0);
    await expect(page).toHaveURL(/\/markets$/);

    await markets.orgSelect.selectOption({ label: `Finder North ${RUN}` });
    await markets.expectNames([TEST_FAIR, CAFE, ATTIC]);
    await markets.phaseToggle('draft').click();
    await expect(markets.phaseToggle('draft')).toHaveAttribute('aria-pressed', 'true');
    await markets.expectNames([TEST_FAIR, ATTIC]);
    await markets.phaseToggle('applications').click();
    await markets.expectNames([TEST_FAIR, CAFE, ATTIC]);
    await markets.sortSelect.selectOption('name');
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);
    await markets.searchInput.fill('a');
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);
    await markets.searchInput.fill('sale');
    await markets.expectNames([ATTIC]);
    await markets.searchInput.fill('e');
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);

    await markets.openMarket(CAFE);
    await expect(page).toHaveURL(/\/markets\/[^/?]+/);
    await page.goBack();
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);
    await expect(markets.sortSelect).toHaveValue('name');
    await expect(markets.searchInput).toHaveValue('e');
    await expect(markets.phaseToggle('draft')).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);

    await markets.phaseToggle('draft').click();
    await expect(markets.pressedPhases).toHaveCount(1);
    await markets.phaseToggle('applications').click();
    await expect(markets.pressedPhases).toHaveCount(0);
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);

    await markets.phaseToggle('draft').press('Enter');
    await expect(markets.phaseToggle('draft')).toHaveAttribute('aria-pressed', 'true');
    await markets.expectNames([ATTIC, TEST_FAIR]);
    await expect(markets.phaseToggle('draft')).toBeFocused();
    await markets.phaseToggle('draft').press('Space');
    await expect(markets.pressedPhases).toHaveCount(0);
    await markets.expectNames([ATTIC, CAFE, TEST_FAIR]);
    await expect(markets.phaseToggle('draft')).toBeFocused();
  });

  test('an address naming what no longer exists opens onto every market', async ({ page }) => {
    const markets = new MarketsPage(page);
    await markets.goto('?org=gone&phase=bogus&sort=sideways&q=');
    await markets.expectNames(ALL);
    await expect(markets.orgSelect).toHaveValue('');
    await expect(markets.sortSelect).toHaveValue('date');
  });

  test('the phase filter offers only the phases a market can reach', async ({ page }) => {
    const markets = new MarketsPage(page);
    await markets.goto('?phase=offers');
    await markets.expectNames(ALL);
    await expect(markets.pressedPhases).toHaveCount(0);
    await expect(markets.phaseToggle('offers')).toHaveCount(0);
    expect(await markets.offeredPhases()).toEqual([
      'draft',
      'applications',
      'assignment',
      'market_days',
      'archived',
    ]);
  });

  test.describe('on a phone', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    });

    const widths = (page: Page) =>
      page.evaluate(() => ({
        layout: window.innerWidth,
        page: document.documentElement.scrollWidth,
        zoom: window.visualViewport?.scale ?? 1,
      }));

    async function expectInside(locator: Locator, what: string): Promise<void> {
      const box = await locator.boundingBox();
      expect(box, `${what} is drawn`).not.toBeNull();
      expect(box!.x, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${what} ends inside the window`).toBeLessThanOrEqual(390);
    }

    test("the list keeps the phone's width, and its dialogs open inside it", async ({ page }) => {
      const markets = new MarketsPage(page);
      await markets.goto();
      await markets.expectNames(ALL);
      expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
      for (const name of [TEST_FAIR, CAFE, WINTER, ATTIC])
        await expectInside(markets.card(name), `${name}'s card`);

      await markets.card(CAFE).getByTestId('market-card-manage-button').tap();
      const manage = page.getByTestId('manage-market-window');
      await expect(manage).toBeVisible();
      await expectInside(manage, 'Manage market');
      await page.getByTestId('manage-market-permissions-open').tap();
      await expect(page.getByTestId('manage-market-permission-source').first()).toBeVisible();
      await expectInside(page.getByTestId('manage-market-permissions-window'), 'Permissions');
      expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
      await page.getByTestId('manage-market-permissions-close-button').tap();
      await page.getByTestId('manage-market-close-button').tap();
      await expect(manage).toBeHidden();

      await page.getByTestId('markets-create-button').tap();
      const create = page.getByTestId('new-market-window');
      await expect(create).toBeVisible();
      await expectInside(create, 'the new-market dialog');
      expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
    });
  });
});
