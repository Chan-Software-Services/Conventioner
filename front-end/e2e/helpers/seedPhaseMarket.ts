import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { completePlan, loginViaApi, ensureTestOrgAuthenticated } from './seeds';
import { decideReviewSetup } from './decideReviewSetup';
import { mongoEval } from './mongo';
import { uniqueMarketName } from './uniqueName';
import { saveApplicationForm } from './saveApplicationForm';

export interface PhaseMarketSeed {
  marketId: string;
  marketName: string;
  orgId: string;
  userId: string;
}

const TWO_FIELDS = [
  { key: 'name', label: 'Name', type: 'text', required: false, options: [], order: 0 },
  { key: 'category', label: 'Category', type: 'text', required: false, options: [], order: 1 },
];

export async function seedPhaseMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: { intakeMode?: 'csv' | 'form'; orgId?: string; reviewSetupUndecided?: boolean } = {},
): Promise<PhaseMarketSeed> {
  const userId = await loginViaApi(request, baseURL, email, password);
  const orgId = options.orgId ?? (await ensureTestOrgAuthenticated(request, baseURL));

  const marketName = uniqueMarketName('E2E Phase');
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      setupObject: completePlan(),
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await saveApplicationForm(request, baseURL, marketId, { fields: TWO_FIELDS });
  if (!options.reviewSetupUndecided) await decideReviewSetup(request, baseURL, marketId);

  return { marketId, marketName, orgId, userId };
}

export async function transitionMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  marketId: string,
  toPhase: string,
): Promise<void> {
  const res = await request.post(`${baseURL}/markets/${marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase },
  });
  if (!res.ok()) {
    throw new Error(`Transition to ${toPhase} failed: ${res.status()} ${await res.text()}`);
  }
}

export function seedApplicationWithStatus(
  marketId: string,
  status: string,
  applicantEmail = 'applicant@example.com',
  formData: Record<string, unknown> = { name: 'Test App', category: 'Crafts' },
): string {
  const applicationId = randomUUID();
  mongoEval(
    `db.applications.insertOne(${JSON.stringify({
      id: applicationId,
      market_id: marketId,
      applicant_email: applicantEmail,
      form_data: formData,
      status,
      application_type: 'main',
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })})`,
  );
  return applicationId;
}

export async function seedFormlessPhaseMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  withDates: boolean,
  options: { intakeMode?: 'csv' | 'form'; reviewSetupUndecided?: boolean } = {},
): Promise<PhaseMarketSeed> {
  const userId = await loginViaApi(request, baseURL, email, password);
  const orgId = await ensureTestOrgAuthenticated(request, baseURL);

  const marketName = `E2E Formless ${randomUUID().slice(0, 8)}`;
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
      setupObject: withDates
        ? completePlan()
        : {
            priority: [],
            marketDates: [],
            tiers: [],
            locations: [],
            sections: [],
            assignmentOptions: {},
          },
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };
  if (!options.reviewSetupUndecided) await decideReviewSetup(request, baseURL, marketId);

  return { marketId, marketName, orgId, userId };
}

export function seedStoredAssignment(marketId: string, emails: string[] = ['walk-a@example.com']) {
  const vendorAssignments = emails.map((email, index) => ({
    email,
    date: '2026-08-01',
    tableCode: `A${index + 1}`,
    tableChoice: 'Full Table',
    section: 'Main Hall',
    tier: 'Standard',
    location: 'Hall',
  }));

  mongoEval(
    `db.markets.updateOne({id:${JSON.stringify(marketId)}}, {$set:{"assignmentObject.vendorAssignments": ${JSON.stringify(vendorAssignments)}, "assignmentObject.state": "run", "assignmentObject.madeFrom": {legacy: "before-fingerprints"}}})`,
  );
}
