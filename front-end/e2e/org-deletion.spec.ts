import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import type { APIRequestContext } from '@playwright/test';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { SEED_MARKET_DATE, completePlan, loginViaApi, publishResults } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';
import { decideReviewSetup } from './helpers/decideReviewSetup';
import { saveApplicationForm } from './helpers/saveApplicationForm';

async function makeOrg(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.post(`${BACKEND_URL}/organizations`, {
    headers: { 'Content-Type': 'application/json' },
    data: { name },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const listed = await request.get(`${BACKEND_URL}/organizations`);
  const orgs = ((await listed.json()) as { organizations: Array<{ id: string; name: string }> })
    .organizations;
  return orgs.find((o) => o.name === name)!.id;
}

async function makeMarket(
  request: APIRequestContext,
  orgId: string,
  name: string,
  intakeMode: 'csv' | 'form' = 'csv',
): Promise<string> {
  const res = await request.post(`${BACKEND_URL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      intakeMode,
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { market_id: string }).market_id;
}

async function transition(request: APIRequestContext, marketId: string, toPhase: string) {
  const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
    data: { toPhase },
  });
  expect(res.ok(), `transition to ${toPhase}: ${await res.text()}`).toBeTruthy();
}

async function runThenArchive(request: APIRequestContext, marketId: string) {
  await saveApplicationForm(request, BACKEND_URL, marketId, {
    fields: [{ key: 'business_name', label: 'Business name', type: 'text', order: 0 }],
  });
  seedApprovedVendor(marketId, 'ran-vendor@example.com', {
    dates: [SEED_MARKET_DATE],
    tiers: ['Gold'],
  });
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: SEED_MARKET_DATE }],
    tiers: [{ id: 0, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      { name: 'A', location: { name: 'Main Hall' }, tier: { id: 0, name: 'Gold' }, count: 2 },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
  });
  await decideReviewSetup(request, BACKEND_URL, marketId);
  for (const toPhase of ['applications', 'assignment']) {
    await transition(request, marketId, toPhase);
  }
  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok(), await run.text()).toBeTruthy();
  await publishResults(request, BACKEND_URL, TEST_USER.email, marketId);
  await transition(request, marketId, 'market_days');
  await transition(request, marketId, 'archived');
}

test.describe('Deleting an organization', () => {
  test.beforeEach(async ({ request }) => {
    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('is refused while it holds a market that is under way, and names which', async ({
    authenticatedPage: page,
    request,
  }) => {
    const orgName = `E2E DelBlocked ${Date.now()}`;
    const orgId = await makeOrg(request, orgName);
    const liveName = `Live Market ${Date.now()}`;
    const live = await makeMarket(request, orgId, liveName, 'form');
    await saveApplicationForm(request, BACKEND_URL, live, {
      fields: [{ key: 'business_name', label: 'Business name', type: 'text', order: 0 }],
    });
    await savePlan(request, BACKEND_URL, TEST_USER.email, live, completePlan());
    await decideReviewSetup(request, BACKEND_URL, live);
    await transition(request, live, 'applications');

    const orgs = new OrganizationsPage(page);
    await orgs.goto();
    await orgs.waitForLoaded();
    const card = await orgs.findCard(orgName);
    await card.getByTestId('organizations-manage-button').click();
    await orgs.waitForManageOverlay();
    await orgs.clickDelete();

    await expect(orgs.deleteBlocked).toBeVisible({ timeout: 10000 });
    await expect(orgs.blockingMarkets.filter({ hasText: liveName })).toBeVisible();
    await expect(orgs.deleteConfirmButton).toBeDisabled();

    const direct = await request.delete(`${BACKEND_URL}/organizations/${orgId}`);
    expect(direct.status()).toBe(409);
    expect((await direct.json()).error).toBe('organization_has_live_markets');

    const stillThere = await request.get(`${BACKEND_URL}/markets/${live}`);
    expect(stillThere.status()).toBe(200);
  });

  test('names what it destroys per market, then destroys it', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const orgName = `E2E DelSafe ${Date.now()}`;
    const orgId = await makeOrg(request, orgName);
    const draftName = `Forgotten Draft ${Date.now()}`;
    const archivedName = `Market That Ran ${Date.now()}`;
    const abandonedName = `Abandoned Market ${Date.now()}`;
    const draft = await makeMarket(request, orgId, draftName);
    const archived = await makeMarket(request, orgId, archivedName);
    const abandoned = await makeMarket(request, orgId, abandonedName);
    await runThenArchive(request, archived);
    await transition(request, abandoned, 'archived');

    const orgs = new OrganizationsPage(page);
    await orgs.goto();
    await orgs.waitForLoaded();
    const card = await orgs.findCard(orgName);
    await card.getByTestId('organizations-manage-button').click();
    await orgs.waitForManageOverlay();
    await orgs.clickDelete();

    await expect(orgs.deleteWindow).toBeVisible({ timeout: 5000 });
    await expect(orgs.doomedMarkets).toHaveCount(3, { timeout: 10000 });
    await expect(orgs.doomedMarkets.filter({ hasText: draftName })).toBeVisible();
    await expect(orgs.doomedMarkets.filter({ hasText: archivedName })).toBeVisible();
    await expect(orgs.doomedMarkets.filter({ hasText: abandonedName })).toBeVisible();

    const archivedRow = orgs.doomedMarkets.filter({ hasText: archivedName });
    await expect(archivedRow.getByTestId('delete-org-public-url')).toBeVisible();
    for (const name of [draftName, abandonedName]) {
      await expect(
        orgs.doomedMarkets.filter({ hasText: name }).getByTestId('delete-org-public-url'),
      ).toHaveCount(0);
    }

    await page.screenshot({ path: testInfo.outputPath('01-delete-org-confirmation.png') });

    await orgs.confirmDelete();
    await expect(card).not.toBeVisible({ timeout: 10000 });

    for (const marketId of [draft, archived, abandoned]) {
      const gone = await request.get(`${BACKEND_URL}/markets/${marketId}`);
      expect(gone.status(), 'a market was left belonging to nothing').toBe(404);
    }
  });

  test('an organization with no markets says so and deletes cleanly', async ({
    authenticatedPage: page,
    request,
  }) => {
    const orgName = `E2E DelEmpty ${Date.now()}`;
    await makeOrg(request, orgName);

    const orgs = new OrganizationsPage(page);
    await orgs.goto();
    await orgs.waitForLoaded();
    const card = await orgs.findCard(orgName);
    await card.getByTestId('organizations-manage-button').click();
    await orgs.waitForManageOverlay();
    await orgs.clickDelete();

    await expect(page.getByTestId('delete-org-no-markets')).toBeVisible({ timeout: 10000 });
    await orgs.confirmDelete();
    await expect(card).not.toBeVisible({ timeout: 10000 });
  });
});
