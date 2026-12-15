import { expect, request as apiRequest } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';

/**
 * Approve an organization (T832, ADR 0051), as the site admin does: only an approved organization
 * creates markets, and an organization an account other than `TEST_USER` makes is not approved as
 * it is made. Every local, worktree and CI stack names `TEST_USER`, the fixture organizer, the site
 * admin (`SITE_ADMIN_EMAILS` in `docker-compose.yml`), so this signs in as them on a request
 * context of its own, never on the caller's (a sign-in ends the sign-in that context held), sends
 * `PUT /site-admin/organizations/<id>/approval`, and disposes of the context.
 *
 * An organization `TEST_USER` makes needs no call: the site admin's own creation approves it.
 * Approving an approved organization is not a refusal, so the call is safe to repeat.
 */
export async function approveOrganization(orgId: string): Promise<void> {
  const siteAdmin = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  try {
    const login = await siteAdmin.post(`${BACKEND_URL}/login`, {
      data: { email: TEST_USER.email, password: TEST_USER.password },
      headers: { 'Content-Type': 'application/json' },
    });
    expect(login.ok(), await login.text()).toBe(true);
    const approved = await siteAdmin.put(
      `${BACKEND_URL}/site-admin/organizations/${orgId}/approval`,
    );
    expect(approved.ok(), await approved.text()).toBe(true);
  } finally {
    await siteAdmin.dispose();
  }
}
