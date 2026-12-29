import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, LoginPage, OrganizationsPage } from './fixtures';
import { placeInOrganization } from './helpers/grantMarketRole';
import { acceptInvitation } from './helpers/invitations';
import { loginViaApi } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';

test.use({ viewport: { width: 1440, height: 900 } });

const ADMIN = { email: 'e2e-org-history-admin@example.com', password: 'e2epassword123' };
const MEMBER = { email: 'e2e-org-history-member@example.com', password: 'e2epassword123' };
const ANSWERED_AND_SHOWN_AT_A_TIME = 25;
const CHANGES_PAST_THE_FIRST_PAGE = ANSWERED_AND_SHOWN_AT_A_TIME + 5;
const BOX_MOST_28REM_AT_16PX = 28 * 16;

test.beforeAll(() => {
  ensureVerifiedUser(ADMIN.email, ADMIN.password);
  ensureVerifiedUser(MEMBER.email, MEMBER.password);
});

async function ok(response: Awaited<ReturnType<APIRequestContext['post']>>) {
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function makeOrganization(request: APIRequestContext): Promise<{ id: string; name: string }> {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const name = `E2E History Org ${Date.now()}`;
  await ok(await request.post(`${BACKEND_URL}/organizations`, { data: { name } }));
  const listed = await request.get(`${BACKEND_URL}/organizations`);
  const { organizations } = (await listed.json()) as {
    organizations: Array<{ id: string; name: string }>;
  };
  return { id: organizations.find((org) => org.name === name)!.id, name };
}

async function openManage(page: Page, name: string): Promise<OrganizationsPage> {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await orgs.waitForLoaded();
  await (await orgs.findCard(name)).getByTestId('organizations-manage-button').click();
  await orgs.waitForManageOverlay();
  return orgs;
}

function today(page: Page): Promise<string> {
  return page.evaluate(() =>
    new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  );
}

async function signedIn(browser: Browser, who: { email: string; password: string }) {
  const context = await browser.newContext();
  await hideDevToolsPanel(context);
  const page = await context.newPage();
  const login = new LoginPage(page);
  await login.goto();
  await login.fillEmail(who.email);
  await login.fillPassword(who.password);
  await login.clickSubmit();
  await login.waitForMarkets();
  return { context, page };
}

test('an admin invited and accepting, and the organization renamed, each read back with who and when', async ({
  authenticatedPage: page,
  request,
}) => {
  const org = await makeOrganization(request);
  const renamed = `${org.name} Renamed`;
  const me = TEST_USER.email;
  const orgs = await openManage(page, org.name);

  await orgs.inviteAdmin(ADMIN.email);
  await expect(orgs.addAdminSent).toHaveText(`Invitation sent to ${ADMIN.email}.`);
  await acceptInvitation(ADMIN, org.id);
  await orgs.renameOrg(renamed);
  await expect(orgs.manageWindow.getByText(renamed, { exact: true })).toBeVisible();

  await expect(orgs.history).toBeVisible();
  await expect(orgs.historySentences).toHaveCount(0);
  await orgs.openHistory();

  await expect(orgs.historySentences).toHaveText([
    `${me} renamed the organization from "${org.name}" to "${renamed}"`,
    `${me} gave ${ADMIN.email} the Admin role, which they accepted`,
    `${me} invited ${ADMIN.email} as an Admin`,
    `Conventioner approved the organization as it was made`,
  ]);
  const day = await today(page);
  for (const when of await orgs.historyEntries.getByTestId('org-history-when').all()) {
    await expect(when).toHaveText(new RegExp(`^${day} at \\d{1,2}:\\d{2}\\s[AP]M$`));
  }

  const rename = await orgs.openHistoryEntry(0);
  await expect(rename).toContainText('Name');
  await expect(rename).toContainText(org.name);
  await expect(rename).toContainText(renamed);

  await orgs.inviteMember(MEMBER.email);
  await expect(orgs.historySentences.first()).toHaveText(
    `${me} invited ${MEMBER.email} as a Member`,
  );
  await expect(orgs.historySentences).toHaveCount(5);
  await acceptInvitation(MEMBER, org.id);
});

test('a member opens the organization and reads its History', async ({ browser, request }) => {
  const org = await makeOrganization(request);
  await placeInOrganization(request, org.id, MEMBER, 'member');

  const { context, page } = await signedIn(browser, MEMBER);
  try {
    const orgs = await openManage(page, org.name);

    await expect(orgs.addMemberButton).toHaveCount(0);
    await expect(orgs.renameInput).toHaveCount(0);
    await orgs.openHistory();
    await expect(orgs.historySentences).toHaveText([
      `${TEST_USER.email} gave ${MEMBER.email} the Member role, which they accepted`,
      `${TEST_USER.email} invited ${MEMBER.email} as a Member`,
      `Conventioner approved the organization as it was made`,
    ]);
  } finally {
    await context.close();
  }
});

test('a long history opens on one page in its box, and the box’s end brings the rest beneath', async ({
  authenticatedPage: page,
  request,
}) => {
  const org = await makeOrganization(request);
  for (let n = 1; n <= CHANGES_PAST_THE_FIRST_PAGE; n++) {
    await ok(
      await request.put(`${BACKEND_URL}/organizations/${org.id}`, {
        data: { name: `${org.name} ${n}` },
      }),
    );
  }
  const orgs = await openManage(page, `${org.name} ${CHANGES_PAST_THE_FIRST_PAGE}`);
  await orgs.openHistory();

  await expect(orgs.historySentences).toHaveCount(ANSWERED_AND_SHOWN_AT_A_TIME);
  const first = await orgs.historySentences.allInnerTexts();
  const height = await orgs.historyBox.evaluate((box) => box.clientHeight);
  expect(height).toBeLessThanOrEqual(BOX_MOST_28REM_AT_16PX);
  await expect(orgs.historyBoxShadeBottom).toBeVisible();
  await expect(orgs.history).not.toContainText('Load more');

  await orgs.scrollHistoryToEnd();
  await expect(orgs.historySentences).toHaveCount(CHANGES_PAST_THE_FIRST_PAGE + 1);

  const all = await orgs.historySentences.allInnerTexts();
  expect(all.slice(0, ANSWERED_AND_SHOWN_AT_A_TIME)).toEqual(first);
  expect(all.at(-2)).toBe(
    `${TEST_USER.email} renamed the organization from "${org.name}" to "${org.name} 1"`,
  );
  expect(all.at(-1)).toBe('Conventioner approved the organization as it was made');
  expect(await orgs.historyBox.evaluate((box) => box.clientHeight)).toBe(height);
  await expect(orgs.historySentinel).toHaveCount(0);

  await orgs.scrollHistoryToEnd();
  await expect(orgs.historyBoxShadeBottom).toHaveCount(0);
});

test('a long record of changes to the default scrolls by the keys alone, a box with no control in it', async ({
  authenticatedPage: page,
  request,
}) => {
  const org = await makeOrganization(request);
  for (let n = 0; n < CHANGES_PAST_THE_FIRST_PAGE; n++) {
    await ok(
      await request.put(`${BACKEND_URL}/organizations/${org.id}/default-permissions/check-in`, {
        data: { role: n % 2 ? 'editor' : 'admin' },
      }),
    );
  }
  const orgs = await openManage(page, org.name);
  await orgs.showDefaults();

  await expect(orgs.defaultChanges).toHaveCount(ANSWERED_AND_SHOWN_AT_A_TIME);
  await expect(page.getByRole('region', { name: 'Changes' })).toHaveAttribute('tabindex', '0');
  const height = await orgs.defaultChangesBox.evaluate((box) => box.clientHeight);
  expect(height).toBeLessThanOrEqual(BOX_MOST_28REM_AT_16PX);

  await orgs.defaultChangesBox.focus();
  await expect(orgs.defaultChangesBox).toBeFocused();
  await expect(async () => {
    await page.keyboard.press('End');
    await expect(orgs.defaultChanges).toHaveCount(CHANGES_PAST_THE_FIRST_PAGE, { timeout: 250 });
  }).toPass({ timeout: 15_000 });

  await expect(orgs.defaultChangesBox).toBeFocused();
  expect(await orgs.defaultChangesBox.evaluate((box) => box.clientHeight)).toBe(height);
  await expect(orgs.defaultsWindow).not.toContainText('Load more');
});
