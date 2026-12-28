import type { APIRequestContext } from '@playwright/test';

export async function decideReviewSetup(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
): Promise<void> {
  const writes: [string, Record<string, unknown>][] = [
    ['review-highlights', { keys: [], nothingLeadsTheCard: true }],
    ['rejection-rules', { rules: [], noAutomaticRejections: true }],
  ];
  for (const [path, data] of writes) {
    const res = await request.put(`${baseURL}/markets/${marketId}/${path}`, { data });
    if (!res.ok()) {
      throw new Error(`Deciding ${path} failed: ${res.status()} ${await res.text()}`);
    }
  }
}
