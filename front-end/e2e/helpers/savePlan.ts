import type { APIRequestContext } from '@playwright/test';

export async function savePlan(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  marketId: string,
  setupObject: Record<string, unknown>,
  intakeMode?: 'csv' | 'form',
): Promise<number> {
  const address = `${baseURL}/markets/${encodeURIComponent(marketId)}`;
  const read = await request.get(address);
  if (!read.ok()) {
    throw new Error(`Market read failed: ${read.status()} ${await read.text()}`);
  }
  const { market } = (await read.json()) as { market: { planRevision: number } };
  const res = await request.put(`${address}/plan`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      setupObject,
      ...(intakeMode ? { intakeMode } : {}),
      planRevision: market.planRevision,
    },
  });
  if (!res.ok()) {
    throw new Error(`Plan write failed: ${res.status()} ${await res.text()}`);
  }
  return ((await res.json()) as { planRevision: number }).planRevision;
}
