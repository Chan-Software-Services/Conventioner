import type { APIRequestContext } from '@playwright/test';
import { BACKEND_URL } from '../fixtures';

export async function letVendorsCheckThemselvesIn(
  request: APIRequestContext,
  marketId: string,
): Promise<void> {
  const res = await request.put(`${BACKEND_URL}/markets/${marketId}/self-check-in`, {
    data: { enabled: true },
  });
  if (!res.ok()) {
    throw new Error(
      `Letting vendors check themselves in failed: ${res.status()} ${await res.text()}`,
    );
  }
}
