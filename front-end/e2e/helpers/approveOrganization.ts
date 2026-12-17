import { expect, request as apiRequest } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';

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
