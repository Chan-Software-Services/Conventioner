import type { APIRequestContext } from '@playwright/test';
import { ensureTestOrgAuthenticated, loginViaApi } from './seeds';
import { uniqueMarketName } from './uniqueName';

export interface DraftMarketSeed {
  marketId: string;
  marketName: string;
  userId: string;
}

export async function seedDraftMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: { name?: string; intakeMode?: 'csv' | 'form'; organizationId?: string } = {},
): Promise<DraftMarketSeed> {
  const { name = uniqueMarketName('E2E Draft'), intakeMode } = options;
  const userId = await loginViaApi(request, baseURL, email, password);
  const orgId = options.organizationId ?? (await ensureTestOrgAuthenticated(request, baseURL));
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      ...(intakeMode ? { intakeMode } : {}),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };
  return { marketId, marketName: name, userId };
}
