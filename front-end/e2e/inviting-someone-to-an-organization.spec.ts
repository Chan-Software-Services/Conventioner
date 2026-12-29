import { randomInt } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER, OrganizationsPage } from './fixtures';
import { placeInOrganization } from './helpers/grantMarketRole';
import {
  acceptInvitation,
  inviteToOrganization,
  withdrawInvitation,
  type SentInvitation,
} from './helpers/invitations';
import { loginViaApi } from './helpers/seeds';
import { uniqueMarketName } from './helpers/uniqueName';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { withUser } from './helpers/withUser';

const PASSWORD = 'e2einviteorg123';

const runAddress = (who: string, domain: string) =>
  `e2e-org-${who}-${Date.now()}${randomInt(1000, 10000)}@${domain}`;

function someoneWithAnAccount(who: string) {
  const person = { email: runAddress(who, 'example.com'), password: PASSWORD };
  ensureVerifiedUser(person.email, person.password);
  return person;
}

async function seedOrganization(request: APIRequestContext): Promise<string> {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const made = await request.post(`${BACKEND_URL}/organizations`, {
    data: { name: uniqueMarketName('E2E Inviting Org') },
  });
  expect(made.ok(), await made.text()).toBe(true);
  return (await made.json()).organization_id as string;
}

async function withdrawWhatWaits(request: APIRequestContext, orgId: string): Promise<void> {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const listed = await request.get(`${BACKEND_URL}/organizations/${orgId}/invitations`);
  expect(listed.ok(), await listed.text()).toBe(true);
  const { invitations } = (await listed.json()) as { invitations: SentInvitation[] };
  for (const invitation of invitations) {
    const withdrawn = await withdrawInvitation(request, `organizations/${orgId}`, invitation);
    expect([200, 404], await withdrawn.text()).toContain(withdrawn.status());
  }
}

async function openManage(page: Page, orgId: string): Promise<OrganizationsPage> {
  await page.goto(`/organizations?manage=${orgId}`);
  const orgs = new OrganizationsPage(page);
  await orgs.waitForManageOverlay();
  return orgs;
}

for (const window of [
  { name: 'at a desk', viewport: { width: 1440, height: 900 } },
  { name: 'on a phone', viewport: { width: 390, height: 844 } },
]) {
  test.describe(window.name, () => {
    test.use({ viewport: window.viewport });

    let orgId = '';

    test.afterEach(async ({ request }) => {
      if (orgId) await withdrawWhatWaits(request, orgId);
    });

    test('an invitation answers alike for every address, waits under Invited, and is withdrawn or accepted', async ({
      authenticatedPage: page,
      request,
    }) => {
      orgId = await seedOrganization(request);
      const member = someoneWithAnAccount('member');
      await placeInOrganization(request, orgId, member, 'member');
      const admin = someoneWithAnAccount('admin');
      const newMember = someoneWithAnAccount('new-member');
      const noAccountAdmin = runAddress('no-account-admin', 'example.test');
      const noAccountMember = runAddress('no-account-member', 'example.test');

      const orgs = await openManage(page, orgId);
      await expect(orgs.addAdminButton).toHaveText('Invite admin');
      await expect(orgs.addMemberButton).toHaveText('Invite member');

      await orgs.inviteAdmin(noAccountAdmin);
      await expect(orgs.addAdminSent).toHaveText(`Invitation sent to ${noAccountAdmin}.`);
      await expect(orgs.addAdminError).toHaveCount(0);
      await expect(orgs.addAdminInput).toHaveValue('');
      await orgs.inviteAdmin(admin.email);
      await expect(orgs.addAdminSent).toHaveText(`Invitation sent to ${admin.email}.`);
      await expect(orgs.addAdminError).toHaveCount(0);
      await expect(orgs.addAdminSubmit).toHaveText('Send invitation');
      await orgs.inviteMember(noAccountMember);
      await expect(orgs.addMemberSent).toHaveText(`Invitation sent to ${noAccountMember}.`);
      await orgs.inviteMember(newMember.email);
      await expect(orgs.addMemberSent).toHaveText(`Invitation sent to ${newMember.email}.`);
      await expect(orgs.addMemberError).toHaveCount(0);

      await expect(orgs.invitedRows).toHaveCount(4);
      await expect(orgs.invitedRows.first()).toContainText(newMember.email);
      await expect(orgs.invitation(admin.email)).toContainText(/Invited as admin, until /);
      await expect(orgs.invitation(noAccountAdmin)).toContainText(/Invited as admin, until /);
      await expect(orgs.invitation(noAccountMember)).toContainText(/Invited as member, until /);
      await expect(orgs.adminEmails).toHaveCount(0);
      await expect(orgs.memberEmails).toHaveText([member.email]);
      await expect(orgs.invitedWithdrawButtons).toHaveCount(4);

      await orgs.inviteAdmin(member.email);
      await expect(orgs.addAdminError).toHaveText(
        `${member.email} is already a member of this organization. Make them an admin from their row.`,
      );
      await expect(orgs.addAdminInput).toHaveValue(member.email);
      await expect(orgs.invitedRows).toHaveCount(4);
      await orgs.addAdminCancel.click();
      await orgs.addMemberCancel.click();
      await expect(orgs.addAdminButton).toBeVisible();

      const withdraw = orgs.withdrawButton(noAccountMember);
      await withdraw.click();
      await expect(orgs.withdrawConfirm).toContainText(
        `Withdraw the invitation to ${noAccountMember}?`,
      );
      await expect(orgs.withdrawConsequence).toHaveText('They can no longer accept it.');
      await expect(orgs.withdrawCancelButton).toBeFocused();
      await orgs.withdrawCancelButton.click();
      await expect(orgs.withdrawConfirm).toHaveCount(0);
      await expect(withdraw).toBeFocused();
      await expect(orgs.invitedRows).toHaveCount(4);

      await orgs.withdraw(noAccountMember);
      await expect(orgs.invitation(noAccountMember)).toHaveCount(0);
      await expect(orgs.invitedRows).toHaveCount(3);
      await expect(orgs.manageWindow).toBeVisible();

      await acceptInvitation(admin, orgId);
      await orgs.manageCloseButton.click();
      await expect(orgs.manageWindow).toHaveCount(0);
      await openManage(page, orgId);
      await expect(orgs.adminEmails).toHaveText([admin.email]);
      await expect(orgs.invitation(admin.email)).toHaveCount(0);
      await expect(orgs.invitedRows).toHaveCount(2);

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(window.viewport.width);
    });

    test('a withdrawal confirmed before the invitation was sent again leaves the new one, and says why', async ({
      authenticatedPage: page,
      request,
    }) => {
      orgId = await seedOrganization(request);
      const invited = runAddress('sent-again', 'example.test');
      await inviteToOrganization(request, orgId, invited, 'member');
      const orgs = await openManage(page, orgId);
      await orgs.withdrawButton(invited).click();
      await expect(orgs.withdrawConfirm).toBeVisible();

      const otherTab = await page.context().newPage();
      await otherTab.setViewportSize(window.viewport);
      const there = await openManage(otherTab, orgId);
      await there.inviteMember(invited);
      await expect(there.addMemberSent).toHaveText(`Invitation sent to ${invited}.`);
      await otherTab.close();

      await orgs.withdrawConfirmButton.click();
      await expect(orgs.withdrawError).toHaveText(
        'That invitation was sent again meanwhile. Read the invitations again, and withdraw it if you still mean to.',
      );
      await expect(orgs.withdrawConfirm).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(window.viewport.width);

      await orgs.withdrawCancelButton.click();
      await expect(orgs.withdrawConfirm).toHaveCount(0);
      await expect(orgs.invitation(invited)).toHaveCount(1);
      await orgs.withdraw(invited);
      await expect(orgs.invitation(invited)).toHaveCount(0);
    });

    test('an admin reads every invitation, and withdraws only the member ones', async ({
      browser,
      request,
    }) => {
      orgId = await seedOrganization(request);
      const admin = someoneWithAnAccount('reading-admin');
      await placeInOrganization(request, orgId, admin, 'admin');
      const invitedAdmin = runAddress('invited-admin', 'example.test');
      const invitedMember = runAddress('invited-member', 'example.test');
      await inviteToOrganization(request, orgId, invitedAdmin, 'admin');
      await inviteToOrganization(request, orgId, invitedMember, 'member');

      await withUser(
        browser,
        admin.email,
        admin.password,
        async (page) => {
          const orgs = await openManage(page, orgId);
          await expect(orgs.invitedRows).toHaveCount(2);
          await expect(orgs.invitation(invitedAdmin)).toContainText(/Invited as admin, until /);
          await expect(orgs.withdrawButton(invitedAdmin)).toHaveCount(0);
          await expect(orgs.withdrawButton(invitedMember)).toHaveCount(1);
          await expect(orgs.addAdminButton).toHaveCount(0);
          await expect(orgs.addMemberButton).toHaveText('Invite member');

          await orgs.withdraw(invitedMember);
          await expect(orgs.invitedRows).toHaveCount(1);
          await expect(orgs.invitation(invitedAdmin)).toBeVisible();
        },
        { viewport: window.viewport },
      );
    });
  });
}
