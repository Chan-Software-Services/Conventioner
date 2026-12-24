import { request, type APIRequestContext } from '@playwright/test';
import { decideReviewSetup } from '../e2e/helpers/decideReviewSetup';
import { mongoEval } from '../e2e/helpers/mongo';
import { saveApplicationForm } from '../e2e/helpers/saveApplicationForm';
import { approvedVendorApplication, insertApplications } from '../e2e/helpers/seedApplication';
import { transitionMarket } from '../e2e/helpers/seedPhaseMarket';
import { ensureTestOrgAuthenticated, loginViaApi, marketNameToSlug } from '../e2e/helpers/seeds';
import { backendURL, stack } from '../e2e/helpers/stack';

export const ORGANIZER = { email: 'e2e@example.com', password: 'e2epassword123' };

const MARKET_NAME = 'Harbour Baseline Market';
const DATES = ['2099-08-01', '2099-08-08'];
const TIERS = ['Gold', 'Silver'];
const SECTIONS = ['Main Hall', 'Mezzanine and the long gallery'];
const CATEGORIES = ['Ceramics and pottery', 'Prints, zines and illustration', 'Jewellery'];
const BUSINESSES = [
  'Alexandria Montgomery-Featherstonehaugh Ceramics and Handmade Stoneware Studio',
  'Bob Prints',
  'Wildflower Apothecary: Small-batch Soaps, Salves and Botanical Candles',
];
const STATUSES = ['open', 'under_review', 'reviewer_approved'];

const PLAN = {
  priority: [],
  marketDates: DATES.map((date) => ({ date })),
  tiers: TIERS.map((name, id) => ({ id, name })),
  locations: [{ name: 'Old Cannery' }],
  sections: SECTIONS.map((name, id) => ({
    name,
    location: { name: 'Old Cannery' },
    tier: { id, name: TIERS[id] },
    count: 10,
  })),
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
};

const FIELDS = [
  { key: 'business_name', label: 'Business name', type: 'text', required: true, options: [] },
  { key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES },
].map((field, order) => ({ ...field, order }));

function applications(marketId: string) {
  return Array.from({ length: 18 }, (_, i) => ({
    ...approvedVendorApplication(marketId, `applicant${String(i).padStart(2, '0')}@example.com`, {
      dates: DATES,
      tiers: TIERS,
      sections: SECTIONS,
      fullName: `Applicant Number ${i} Featherstonehaugh`,
      submittedAt: new Date(Date.UTC(2026, 10, 1 + i, 18, 30)).toISOString(),
      extra: {
        business_name: `${BUSINESSES[i % BUSINESSES.length]} ${i}`,
        category: CATEGORIES[i % CATEGORIES.length],
      },
    }),
    status: STATUSES[i % STATUSES.length],
  }));
}

function marketAlreadySeeded(): string | null {
  const id = mongoEval(
    `print(db.markets.findOne({ name: ${JSON.stringify(MARKET_NAME)} })?.id ?? '')`,
  ).trim();
  return id || null;
}

async function seedMarket(api: APIRequestContext, backend: string): Promise<string> {
  await loginViaApi(api, backend, ORGANIZER.email, ORGANIZER.password);
  const organizationId = await ensureTestOrgAuthenticated(api, backend);
  const made = await api.post(`${backend}/markets`, {
    data: {
      name: MARKET_NAME,
      creationDate: new Date(Date.UTC(2026, 9, 1)).toISOString(),
      organizationId,
      intakeMode: 'form',
      setupObject: PLAN,
    },
  });
  if (!made.ok()) throw new Error(`Market creation failed: ${made.status()} ${await made.text()}`);
  const { market_id: marketId } = (await made.json()) as { market_id: string };
  await saveApplicationForm(api, backend, marketId, { fields: FIELDS });
  await decideReviewSetup(api, backend, marketId);
  insertApplications(applications(marketId));
  await transitionMarket(api, backend, ORGANIZER.email, marketId, 'applications');
  return marketId;
}

export default async function seed(): Promise<void> {
  mongoEval('db.sign_in_attempts.deleteMany({})');
  const backend = process.env.BACKEND_URL || backendURL(stack().backendPort);
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  try {
    const marketId = marketAlreadySeeded() ?? (await seedMarket(api, backend));
    process.env.SCREENSHOT_MARKET_ID = marketId;
    process.env.SCREENSHOT_MARKET_SLUG = marketNameToSlug(MARKET_NAME);
  } finally {
    await api.dispose();
  }
}
