import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL } from '../fixtures';
import { approveOrganization } from './approveOrganization';
import { seedDraftMarket } from './seedDraftMarket';
import { loginViaApi } from './seeds';
import { uniqueMarketName } from './uniqueName';
import { ensureVerifiedUser } from './verifiedUser';

export interface OrganizationOwner {
  ownerEmail: string;
  password: string;
}

export interface OrganizationLookSeed extends OrganizationOwner {
  organizationId: string;
  organizationName: string;
  marketId: string;
  marketName: string;
}

const unique = () => `${Date.now()}-${randomInt(1_000_000)}`;

export async function seedOrganizationMarket(
  request: APIRequestContext,
  {
    colour,
    logoPath,
    owner = {
      ownerEmail: `e2e-look-${unique()}@example.com`,
      password: 'e2elookpassword123',
    },
    marketName = uniqueMarketName('E2E Look'),
  }: { colour?: string; logoPath?: string; owner?: OrganizationOwner; marketName?: string },
): Promise<OrganizationLookSeed> {
  const { ownerEmail, password } = owner;
  const organizationName = `E2E Look Org ${unique()}`;

  ensureVerifiedUser(ownerEmail, password);
  await loginViaApi(request, BACKEND_URL, ownerEmail, password);
  const created = await request.post(`${BACKEND_URL}/organizations`, {
    data: { name: organizationName },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { organization_id: organizationId } = (await created.json()) as { organization_id: string };
  await approveOrganization(organizationId);

  if (colour || logoPath) {
    const saved = await request.put(`${BACKEND_URL}/organizations/${organizationId}/look`, {
      multipart: {
        ...(colour ? { colour } : {}),
        ...(logoPath
          ? {
              logo: { name: 'logo.png', mimeType: 'image/png', buffer: readFileSync(logoPath) },
            }
          : {}),
      },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
  }

  const { marketId } = await seedDraftMarket(request, BACKEND_URL, ownerEmail, password, {
    name: marketName,
    intakeMode: 'form',
    organizationId,
  });
  return { ownerEmail, password, organizationId, organizationName, marketId, marketName };
}
