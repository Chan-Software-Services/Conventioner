import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL } from '../fixtures';
import { approveOrganization } from './approveOrganization';
import { seedDraftMarket } from './seedDraftMarket';
import { loginViaApi } from './seeds';
import { uniqueMarketName } from './uniqueName';
import { ensureVerifiedUser } from './verifiedUser';

export interface OrganizationLookSeed {
  ownerEmail: string;
  password: string;
  organizationId: string;
  organizationName: string;
  marketId: string;
  marketName: string;
}

export async function seedMarketWithALook(
  request: APIRequestContext,
  look: { colour?: string; logoPath?: string },
): Promise<OrganizationLookSeed> {
  const marketName = uniqueMarketName('E2E Look');
  const unique = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const ownerEmail = `e2e-look-${unique}@example.com`;
  const password = 'e2elookpassword123';
  const organizationName = `E2E Look Org ${unique}`;

  ensureVerifiedUser(ownerEmail, password);
  await loginViaApi(request, BACKEND_URL, ownerEmail, password);
  const created = await request.post(`${BACKEND_URL}/organizations`, {
    data: { name: organizationName },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { organization_id: organizationId } = (await created.json()) as { organization_id: string };
  await approveOrganization(organizationId);

  if (look.colour || look.logoPath) {
    const saved = await request.put(`${BACKEND_URL}/organizations/${organizationId}/look`, {
      multipart: {
        ...(look.colour ? { colour: look.colour } : {}),
        ...(look.logoPath
          ? {
              logo: {
                name: 'logo.png',
                mimeType: 'image/png',
                buffer: readFileSync(look.logoPath),
              },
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
