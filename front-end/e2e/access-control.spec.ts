import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, TEST_USER, OrganizationsPage, BACKEND_URL } from './fixtures';
import { loginViaApi } from './helpers/seeds';
import { withUser } from './helpers/withUser';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole, placeInOrganization } from './helpers/grantMarketRole';

const ORG_MEMBER = {
  email: 'e2e-access-member@example.com',
  password: 'e2eaccessmember123',
};
const OUTSIDER = {
  email: 'e2e-access-outsider@example.com',
  password: 'e2eaccessoutsider123',
};

async function gotoMarketsLoaded(page: Page): Promise<void> {
  await page.goto('/markets');
  await page.waitForSelector('.markets-view', { timeout: 10000 });
  await expect(page.getByText('Loading markets')).toHaveCount(0, { timeout: 10000 });
  await expect(page.getByTestId('markets-read-failed')).toHaveCount(0);
}

function marketCard(page: Page, marketName: string) {
  return page.locator('[data-testid="market-card"]').filter({ hasText: marketName });
}

async function createTestOrg(
  request: APIRequestContext,
  name: string,
): Promise<{ orgId: string; orgName: string }> {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);

  const orgName = `${name} ${Date.now()}`;
  const createRes = await request.post(`${BACKEND_URL}/organizations`, {
    headers: {
      'Content-Type': 'application/json',
    },
    data: { name: orgName },
  });
  if (!createRes.ok()) {
    throw new Error(`Org creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const orgId = (await createRes.json()).organization_id as string;
  return { orgId, orgName };
}

async function createMarket(
  request: APIRequestContext,
  name: string,
  orgId: string,
): Promise<string> {
  const res = await request.post(`${BACKEND_URL}/markets`, {
    headers: {
      'Content-Type': 'application/json',
    },
    data: {
      name,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
    },
  });
  if (!res.ok()) {
    throw new Error(`Market creation failed: ${res.status()} ${await res.text()}`);
  }
  return (await res.json()).market_id as string;
}

async function apiGetMarket(
  request: APIRequestContext,
  email: string,
  password: string,
  marketId: string,
): Promise<{ status: number; body: unknown }> {
  await loginViaApi(request, BACKEND_URL, email, password);
  const res = await request.get(`${BACKEND_URL}/markets/${encodeURIComponent(marketId)}`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = await res.text();
  }
  return { status: res.status(), body };
}

test.describe('Market visibility - org membership', () => {
  let marketId: string;
  let marketName: string;

  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(ORG_MEMBER.email, ORG_MEMBER.password);
    ensureVerifiedUser(OUTSIDER.email, OUTSIDER.password);

    const org = await createTestOrg(request, 'E2E Access Org');

    await placeInOrganization(request, org.orgId, ORG_MEMBER, 'member');

    marketName = `E2E Org Access ${Date.now()}`;
    marketId = await createMarket(request, marketName, org.orgId);
  });

  test('org member sees market; outsider does not (paired)', async ({ browser, request }) => {
    await withUser(browser, ORG_MEMBER.email, ORG_MEMBER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).toBeVisible({ timeout: 10000 });
    });

    const memberGet = await apiGetMarket(request, ORG_MEMBER.email, ORG_MEMBER.password, marketId);
    expect(memberGet.status).toBe(200);
    const memberBody = memberGet.body as { market?: { name: string } };
    expect(memberBody.market?.name).toBe(marketName);

    await withUser(browser, OUTSIDER.email, OUTSIDER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).not.toBeVisible({ timeout: 5000 });
      await expect(page.locator('[data-testid="market-card"]')).toHaveCount(0);
    });

    const outsiderGet = await apiGetMarket(request, OUTSIDER.email, OUTSIDER.password, marketId);
    expect(outsiderGet.status).toBe(404);
  });
});

test.describe('Market visibility - explicit role', () => {
  const EXPLICIT_USER = {
    email: 'e2e-access-explicit@example.com',
    password: 'e2eaccessexplicit123',
  };

  let marketId: string;
  let marketName: string;

  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(EXPLICIT_USER.email, EXPLICIT_USER.password);
    ensureVerifiedUser(OUTSIDER.email, OUTSIDER.password);

    const org = await createTestOrg(request, 'E2E Explicit Org');

    marketName = `E2E Explicit Role ${Date.now()}`;
    marketId = await createMarket(request, marketName, org.orgId);

    await grantMarketRole(request, marketId, EXPLICIT_USER, 'viewer');
  });

  test('user with explicit role sees market; outsider does not (paired)', async ({
    browser,
    request,
  }) => {
    await withUser(browser, EXPLICIT_USER.email, EXPLICIT_USER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).toBeVisible({ timeout: 10000 });
    });

    const roleGet = await apiGetMarket(
      request,
      EXPLICIT_USER.email,
      EXPLICIT_USER.password,
      marketId,
    );
    expect(roleGet.status).toBe(200);

    await withUser(browser, OUTSIDER.email, OUTSIDER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).not.toBeVisible({ timeout: 5000 });
    });

    const outsiderGet = await apiGetMarket(request, OUTSIDER.email, OUTSIDER.password, marketId);
    expect(outsiderGet.status).toBe(404);
  });
});

test.describe('Market visibility - org membership changes', () => {
  let marketId: string;
  let marketName: string;
  let orgId: string;

  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(ORG_MEMBER.email, ORG_MEMBER.password);

    const org = await createTestOrg(request, 'E2E Membership Org');
    orgId = org.orgId;

    marketName = `E2E Membership Chg ${Date.now()}`;
    marketId = await createMarket(request, marketName, orgId);
  });

  test('add user to org grants visibility; remove revokes it', async ({ browser, request }) => {
    await withUser(browser, ORG_MEMBER.email, ORG_MEMBER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).not.toBeVisible({ timeout: 5000 });

      const getBefore = await apiGetMarket(
        request,
        ORG_MEMBER.email,
        ORG_MEMBER.password,
        marketId,
      );
      expect(getBefore.status).toBe(404);

      await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
      await placeInOrganization(request, orgId, ORG_MEMBER, 'member');

      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).toBeVisible({ timeout: 10000 });

      const memberUser = await loginViaApi(
        request,
        BACKEND_URL,
        ORG_MEMBER.email,
        ORG_MEMBER.password,
      );
      await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
      const removeRes = await request.delete(
        `${BACKEND_URL}/organizations/${orgId}/users/${memberUser}`,
        {
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );
      if (!removeRes.ok()) {
        throw new Error(`Remove member failed: ${removeRes.status()} ${await removeRes.text()}`);
      }

      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).not.toBeVisible({ timeout: 5000 });
    });

    const getAfter = await apiGetMarket(request, ORG_MEMBER.email, ORG_MEMBER.password, marketId);
    expect(getAfter.status).toBe(404);
  });
});

test.describe('Market visibility - org deletion', () => {
  let marketId: string;
  let marketName: string;
  let orgId: string;
  let orgName: string;

  test.beforeAll(async ({ request }) => {
    ensureVerifiedUser(ORG_MEMBER.email, ORG_MEMBER.password);

    const org = await createTestOrg(request, 'E2E Delete Org');
    orgId = org.orgId;
    orgName = org.orgName;

    await placeInOrganization(request, orgId, ORG_MEMBER, 'member');

    marketName = `E2E DeleteOrg ${Date.now()}`;
    marketId = await createMarket(request, marketName, orgId);
  });

  test('deleting an org deletes the drafts it holds, for the member and the owner alike', async ({
    browser,
    request,
  }) => {
    test.setTimeout(60_000);

    await withUser(browser, ORG_MEMBER.email, ORG_MEMBER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).toBeVisible({ timeout: 10000 });
    });

    await withUser(browser, TEST_USER.email, TEST_USER.password, async (page) => {
      await page.goto('/organizations');
      await page.waitForSelector('.organizations-view', { timeout: 10000 });

      const orgsPage = new OrganizationsPage(page);
      const orgCard = await orgsPage.findCard(orgName);

      await orgCard.getByTestId('organizations-manage-button').click();
      await orgsPage.waitForManageOverlay();

      await orgsPage.clickDelete();
      await expect(orgsPage.deleteWindow).toBeVisible({ timeout: 5000 });
      await expect(orgsPage.doomedMarkets.filter({ hasText: marketName })).toBeVisible({
        timeout: 10000,
      });

      await expect(orgsPage.deleteConfirmButton).toBeEnabled({ timeout: 10000 });
      await orgsPage.confirmDelete();

      await expect(orgCard).not.toBeVisible({ timeout: 5000 });
    });

    await withUser(browser, ORG_MEMBER.email, ORG_MEMBER.password, async (page) => {
      await gotoMarketsLoaded(page);
      await expect(marketCard(page, marketName)).not.toBeVisible({ timeout: 5000 });
    });

    const ownerGet = await apiGetMarket(request, TEST_USER.email, TEST_USER.password, marketId);
    expect(ownerGet.status, 'a deleted market is gone, not merely detached').toBe(404);

    const memberGet = await apiGetMarket(request, ORG_MEMBER.email, ORG_MEMBER.password, marketId);
    expect(memberGet.status).toBe(404);
  });
});
