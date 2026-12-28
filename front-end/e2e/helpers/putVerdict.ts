import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';

export interface Verdict {
  status: 'reviewer_approved' | 'reviewer_rejected' | 'needs_follow_up';
  ownerEmail?: string;
}

export async function putVerdict(
  request: APIRequestContext,
  api: string,
  marketId: string,
  applicationId: string,
  verdict: Verdict,
): Promise<APIResponse> {
  const listed = await request.get(`${api}/markets/${marketId}/applications`);
  expect(listed.ok(), await listed.text()).toBeTruthy();
  const applications = (await listed.json()).applications as {
    id: string;
    status: string;
    verdictAt?: string | null;
    updatedAt?: string | null;
  }[];
  const shown = applications.find((application) => application.id === applicationId);
  expect(shown, `application ${applicationId} is listed`).toBeTruthy();
  return request.put(`${api}/markets/${marketId}/applications/${applicationId}/review`, {
    data: {
      ...verdict,
      seen: {
        status: shown!.status,
        verdictAt: shown!.verdictAt ?? null,
        updatedAt: shown!.updatedAt ?? null,
      },
    },
  });
}
