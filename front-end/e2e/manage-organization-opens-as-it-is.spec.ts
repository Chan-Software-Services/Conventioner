import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, APP_API, OrganizationsPage } from './fixtures';
import { loginViaApi } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { acceptInvitation } from './helpers/invitations';
import { uniqueMarketName } from './helpers/uniqueName';

const INVITED = { email: 'e2e-opens-as-it-is@example.com', password: 'e2eopensasitis123' };

test.beforeAll(() => {
  ensureVerifiedUser(INVITED.email, INVITED.password);
});

async function holdTheListsReads(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${APP_API}/organizations`, async (route) => {
    if (route.request().method() === 'GET') await released;
    await route.continue();
  });
  return release;
}

test('reopened before the read closing started has answered, it lists the admin who has since joined', async ({
  authenticatedPage: page,
  request,
}) => {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const name = uniqueMarketName('Opens As It Is Org');
  const made = await request.post(`${BACKEND_URL}/organizations`, { data: { name } });
  expect(made.ok(), await made.text()).toBe(true);
  const orgId = (await made.json()).organization_id as string;

  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  const manage = (await orgs.findCard(name)).getByTestId('organizations-manage-button');
  await manage.click();
  await orgs.waitForManageOverlay();
  await orgs.inviteAdmin(INVITED.email);
  await expect(orgs.invitation(INVITED.email)).toBeVisible();
  await acceptInvitation(INVITED, orgId);

  const release = await holdTheListsReads(page);
  await orgs.manageCloseButton.click();
  await manage.click();
  await expect(orgs.manageWindow).toBeVisible();

  await expect(page.getByTestId('manage-org-admin-list-loading')).toHaveText('Loading admins…');
  await expect(page.getByTestId('manage-org-admin-list-empty')).toHaveCount(0);
  await expect(orgs.addAdminButton).toBeFocused();

  release();
  await expect(orgs.adminEmails).toHaveText([INVITED.email]);
  await expect(orgs.addAdminButton).toBeFocused();
});
