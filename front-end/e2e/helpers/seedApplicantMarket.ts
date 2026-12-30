import crypto, { randomInt } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { loginViaApi, ensureTestOrgAuthenticated, marketNameToSlug } from './seeds';
import { decideReviewSetup } from './decideReviewSetup';
import { seedApplication } from './seedApplication';
import { mongoEval } from './mongo';
import { uniqueMarketName } from './uniqueName';
import { saveApplicationForm } from './saveApplicationForm';

export interface ApplicantMarketSeed {
  marketId: string;
  marketName: string;
  marketSlug: string;
  orgId: string;
}

export const APPLICATION_FIELDS = [
  {
    key: 'business_name',
    label: 'Business Name',
    type: 'text',
    required: true,
    options: [],
    order: 0,
  },
  {
    key: 'product_type',
    label: 'What do you sell?',
    type: 'text',
    required: true,
    options: [],
    order: 1,
  },
];

export const PLAN_DATES = ['2099-08-01', '2099-08-08', '2099-08-15'];
export const PLAN_SECTIONS = ['Main Hall', 'Garden'];
export const PLAN_TABLE_TYPES = ['Full Table', 'Half Table'];
export const PLAN_TIERS = ['Gold', 'Silver'];

export function planSetupObject(dates: string[] = PLAN_DATES) {
  return {
    priority: [],
    marketDates: dates.map((date) => ({ date })),
    tiers: PLAN_TIERS.map((name, id) => ({ id, name })),
    locations: [{ name: 'Indoors' }],
    sections: PLAN_SECTIONS.map((name, index) => ({
      name,
      location: { name: 'Indoors' },
      tier: { id: index, name: PLAN_TIERS[index] },
      count: 4,
    })),
    assignmentOptions: {
      maxAssignmentsPerVendor: null,
      maxHalfTableProportionPerSection: null,
    },
    floorplans: [
      {
        tableTypes: PLAN_TABLE_TYPES.map((name) => ({
          name,
          widthMm: 1800,
          heightMm: 800,
          maxCapacity: 2,
        })),
      },
    ],
  };
}

export async function seedApplicantMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: {
    setupObject?: Record<string, unknown>;
    intakeMode?: 'csv' | 'form';
    fields?: Record<string, unknown>[];
    draft?: boolean;
    name?: string;
    reviewSetupUndecided?: boolean;
    orgId?: string;
  } = {},
): Promise<ApplicantMarketSeed> {
  await loginViaApi(request, baseURL, email, password);
  const orgId = options.orgId ?? (await ensureTestOrgAuthenticated(request, baseURL));

  const marketName = options.name ?? uniqueMarketName('E2E Applicant');
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      intakeMode: options.intakeMode ?? 'form',
      setupObject: options.setupObject ?? planSetupObject(),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await saveApplicationForm(request, baseURL, marketId, {
    fields: options.fields ?? APPLICATION_FIELDS,
  });
  if (!options.reviewSetupUndecided) await decideReviewSetup(request, baseURL, marketId);

  if ((options.intakeMode ?? 'form') === 'csv' || options.draft) {
    return { marketId, marketName, marketSlug: marketNameToSlug(marketName), orgId };
  }

  const transitionRes = await request.post(`${baseURL}/markets/${marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase: 'applications' },
  });
  if (!transitionRes.ok()) {
    throw new Error(
      `Market transition failed: ${transitionRes.status()} ${await transitionRes.text()}`,
    );
  }

  return { marketId, marketName, marketSlug: marketNameToSlug(marketName), orgId };
}

export function anApplicantEmail(prefix = 'applicant-e2e'): string {
  return `${prefix}-${Date.now()}${randomInt(1000, 10000)}@example.com`;
}

export function seedApplicationDoc(marketId: string, applicantEmail: string): string {
  return seedApplication(marketId, applicantEmail, {});
}

export function createApplicantLoginChallenge(
  marketId: string,
  email: string,
  code: string,
  { attempts = 0 }: { attempts?: number } = {},
): void {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
  const codeHash = `${salt}:${hash}`;
  const emailLower = email.toLowerCase();
  const expiryTs = Date.now() + 600_000;
  const createdAt = new Date().toISOString();

  const evalJs = [
    `db.applicant_login_challenges.updateOne(`,
    `  { market_id: ${JSON.stringify(marketId)}, email: ${JSON.stringify(emailLower)} },`,
    `  {`,
    `    $set: {`,
    `      code_hash: ${JSON.stringify(codeHash)},`,
    `      consumed: false,`,
    `      attempts: ${attempts},`,
    `      expires_at: new Date(${expiryTs}),`,
    `      created_at: ${JSON.stringify(createdAt)}`,
    `    },`,
    `    $setOnInsert: { sequence: 1 }`,
    `  },`,
    `  { upsert: true }`,
    `)`,
  ].join('\n');

  mongoEval(evalJs);
}
