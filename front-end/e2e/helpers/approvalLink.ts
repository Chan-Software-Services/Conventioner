import { expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';
import { loginViaApi } from './seeds';
import { ensureVerifiedUser } from './verifiedUser';
import { approveOrganization } from './approveOrganization';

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

export const tokenOf = (url: string): string => new URL(url).hash;

export const APPROVAL_CLUB = {
  email: 'e2e-screens-approval-club@example.com',
  password: 'e2epassword123',
  organizationName: 'The Quayside Potters and Printmakers Guild',
};

export type ApprovalClub = typeof APPROVAL_CLUB;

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

export const APPROVED_NEWCOMER = {
  email: 'e2e-screens-approved-newcomer@example.com',
  password: 'e2epassword123',
  organizationName: 'The Harbourside Gardeners Circle',
};

export type ApprovedNewcomer = typeof APPROVED_NEWCOMER;

export async function ensureApprovedNewcomer(): Promise<ApprovedNewcomer> {
  ensureVerifiedUser(APPROVED_NEWCOMER.email, APPROVED_NEWCOMER.password);
  const newcomer: APIRequestContext = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  let organizationId: string | undefined;
  try {
    await loginViaApi(newcomer, BACKEND_URL, APPROVED_NEWCOMER.email, APPROVED_NEWCOMER.password);
    const listed = await newcomer.get(`${BACKEND_URL}/organizations`);
    expect(listed.ok(), await listed.text()).toBe(true);
    const { organizations = [] } = (await listed.json()) as {
      organizations?: { id: string; name: string }[];
    };
    organizationId = organizations.find((o) => o.name === APPROVED_NEWCOMER.organizationName)?.id;
    if (!organizationId) {
      const made = await newcomer.post(`${BACKEND_URL}/organizations`, {
        headers: { 'Content-Type': 'application/json' },
        data: { name: APPROVED_NEWCOMER.organizationName },
      });
      expect(made.ok(), await made.text()).toBe(true);
      organizationId = ((await made.json()) as { organization_id: string }).organization_id;
    }
  } finally {
    await newcomer.dispose();
  }
  await approveOrganization(organizationId);
  return APPROVED_NEWCOMER;
}
