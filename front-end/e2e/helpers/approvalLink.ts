import { expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';
import { loginViaApi } from './seeds';
import { ensureVerifiedUser } from './verifiedUser';

/**
 * An approval link (T832, ADR 0051), made as the site admin makes one, for a state a screen sweep
 * opens: the Approvals page with a link waiting, and the link page with a link behind it. The
 * spec that walks the whole journey reads its link from the dialog that shows it, as a person
 * would copy it; this reads it from the answer, since a sweep walks a state, not the way to it.
 *
 * Signs in as `TEST_USER`, the site admin of every stack (`SITE_ADMIN_EMAILS` in
 * `docker-compose.yml`), on a request context of its own, never the caller's (a sign-in ends the
 * sign-in that context held), and disposes of it. Returns the link's address, its token after the
 * `#`.
 */
export async function makeApprovalLink(): Promise<string> {
  const siteAdmin = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  try {
    await loginViaApi(siteAdmin, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const made = await siteAdmin.post(`${BACKEND_URL}/site-admin/approval-links`);
    expect(made.status(), await made.text()).toBe(201);
    const { link } = (await made.json()) as { link: { url: string } };
    return link.url;
  } finally {
    await siteAdmin.dispose();
  }
}

/** The fragment of an approval link's address: the token the link page reads. */
export const tokenOf = (url: string): string => new URL(url).hash;

/**
 * A club for the choice on the link page: a verified account owning one organization no one has
 * approved, which no state approves, so every walk finds it waiting. Fixture data.
 */
export const APPROVAL_CLUB = {
  email: 'e2e-screens-approval-club@example.com',
  password: 'e2epassword123',
  organizationName: 'The Quayside Potters and Printmakers Guild',
};

export type ApprovalClub = typeof APPROVAL_CLUB;

/**
 * `APPROVAL_CLUB` and its organization, found by name on a later run and made when missing. A step
 * that reads and then writes, so run under `withStackLock`.
 */
export async function ensureApprovalClub(): Promise<ApprovalClub> {
  ensureVerifiedUser(APPROVAL_CLUB.email, APPROVAL_CLUB.password);
  const club: APIRequestContext = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  try {
    await loginViaApi(club, BACKEND_URL, APPROVAL_CLUB.email, APPROVAL_CLUB.password);
    const listed = await club.get(`${BACKEND_URL}/organizations`);
    expect(listed.ok(), await listed.text()).toBe(true);
    const { organizations = [] } = (await listed.json()) as {
      organizations?: { name: string }[];
    };
    if (!organizations.some((o) => o.name === APPROVAL_CLUB.organizationName)) {
      const made = await club.post(`${BACKEND_URL}/organizations`, {
        headers: { 'Content-Type': 'application/json' },
        data: { name: APPROVAL_CLUB.organizationName },
      });
      expect(made.ok(), await made.text()).toBe(true);
    }
  } finally {
    await club.dispose();
  }
  return APPROVAL_CLUB;
}
