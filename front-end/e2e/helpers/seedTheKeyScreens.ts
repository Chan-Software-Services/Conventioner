import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { BACKEND_URL } from '../fixtures';
import { approveOrganization } from './approveOrganization';
import { decideReviewSetup } from './decideReviewSetup';
import { saveApplicationForm } from './saveApplicationForm';
import { savePlan } from './savePlan';
import { approvedVendorApplication, insertApplications } from './seedApplication';
import { transitionMarket } from './seedPhaseMarket';
import { loginViaApi, marketNameToSlug } from './seeds';
import { assignAndPublish } from './seedTheScreens';
import { ensureVerifiedUser } from './verifiedUser';

export const KEY_SCREENS_ORGANIZER = {
  email: 'e2e-key-screens@example.com',
  password: 'e2epassword123',
};
export const KEY_SCREENS_APPLICANT = 'key-screens-applicant@example.com';

const ORGANIZATION = 'Harbour Makers Collective';
const TAKING_APPLICATIONS = 'Harbour Spring Market';
const RUNNING = 'Harbour Autumn Market';

const DATES = ['2099-08-01', '2099-08-08'];
const TIERS = ['Gold', 'Silver'];
const VENUE = 'Example Hall';
const SECTIONS = ['Main Hall', 'Mezzanine and the long gallery'];
const CATEGORIES = ['Ceramics and pottery', 'Prints, zines and illustration', 'Jewellery'];

const MARKET_MADE_AT = '2026-11-01T18:00:00.000Z';
const REVIEWED_AT = '2026-11-10T18:00:00.000Z';
const PAID_ON = '2026-11-20';
const PART_PAYMENT_CENTS = 5000;

export type KeyScreensMarket = { marketId: string; slug: string };
export type KeyScreensMarkets = {
  takingApplications: KeyScreensMarket;
  running: KeyScreensMarket;
};

type Vendor = { email: string; fullName: string; business: string; category: string };

const APPLICANTS: readonly (Vendor & { status: string })[] = [
  {
    email: 'amelia.thompson@example.com',
    fullName: 'Amelia Thompson',
    business: 'Quillfern Clayworks',
    category: CATEGORIES[0],
    status: 'open',
  },
  {
    email: 'hassan.nguyen@example.com',
    fullName: 'Hassan Nguyen',
    business: 'Mossbarrow Press',
    category: CATEGORIES[1],
    status: 'under_review',
  },
  {
    email: 'cecilia.rodriguez@example.com',
    fullName: 'Cecilia Rodriguez',
    business: 'Tinwhistle Jewellery',
    category: CATEGORIES[2],
    status: 'reviewer_approved',
  },
  {
    email: 'deepa.mehta@example.com',
    fullName: 'Deepa Mehta',
    business: 'Lanternmoss Studio',
    category: CATEGORIES[0],
    status: 'needs_follow_up',
  },
  {
    email: 'jonah.sullivan@example.com',
    fullName: 'Jonah Sullivan',
    business: 'Saltmarrow Paper Goods',
    category: CATEGORIES[1],
    status: 'reviewer_rejected',
  },
];

const HALF_TABLE_VENDOR: Vendor = {
  email: 'isabel.morales@example.com',
  fullName: 'Isabel Morales',
  business: 'Copperkettle Glazes',
  category: CATEGORIES[0],
};
const PART_PAID_VENDOR: Vendor = {
  email: 'elijah.fischer@example.com',
  fullName: 'Elijah Fischer',
  business: 'Thistledown Printworks',
  category: CATEGORIES[1],
};
const UNPAID_VENDOR: Vendor = {
  email: 'hana.novak@example.com',
  fullName: 'Hana Novak',
  business: 'Pebblewick Silver',
  category: CATEGORIES[2],
};

async function answered<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), `${response.url()}: ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

async function approvedOrganization(request: APIRequestContext): Promise<string> {
  const { organizations } = await answered<{ organizations: { id: string; name: string }[] }>(
    await request.get(`${BACKEND_URL}/organizations`),
  );
  const found = organizations.find(({ name }) => name === ORGANIZATION);
  const orgId =
    found?.id ??
    (
      await answered<{ organization_id: string }>(
        await request.post(`${BACKEND_URL}/organizations`, { data: { name: ORGANIZATION } }),
      )
    ).organization_id;
  await approveOrganization(orgId);
  return orgId;
}

async function deleteTheLastRunsMarkets(request: APIRequestContext, orgId: string): Promise<void> {
  const { markets } = await answered<{
    markets: { id: string; name: string; organizationId: string }[];
  }>(await request.get(`${BACKEND_URL}/markets`));
  const stale = markets.filter(
    ({ name, organizationId }) =>
      organizationId === orgId && (name === TAKING_APPLICATIONS || name === RUNNING),
  );
  for (const { id } of stale) {
    await answered(await request.delete(`${BACKEND_URL}/markets/${id}`));
  }
}

async function plannedMarket(
  request: APIRequestContext,
  orgId: string,
  name: string,
): Promise<KeyScreensMarket> {
  const { market_id: marketId } = await answered<{ market_id: string }>(
    await request.post(`${BACKEND_URL}/markets`, {
      data: { name, creationDate: MARKET_MADE_AT, organizationId: orgId, intakeMode: 'form' },
    }),
  );
  await saveApplicationForm(request, BACKEND_URL, marketId, {
    fields: [
      {
        key: 'category',
        label: 'Category',
        type: 'select',
        required: true,
        options: CATEGORIES,
        order: 0,
      },
    ],
  });
  await decideReviewSetup(request, BACKEND_URL, marketId);
  const [gold, silver] = TIERS.map((tier, id) => ({ id, name: tier }));
  await savePlan(request, BACKEND_URL, KEY_SCREENS_ORGANIZER.email, marketId, {
    priority: [],
    marketDates: DATES.map((date) => ({ date })),
    tiers: [gold, silver],
    locations: [{ name: VENUE }],
    sections: SECTIONS.map((section, index) => ({
      name: section,
      location: { name: VENUE },
      tier: index === 0 ? gold : silver,
      count: 2,
    })),
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
    floorplans: null,
    pricing: {
      currency: 'CAD',
      halfTablePercent: 50,
      everyoneElse: [
        { tier: gold.name, cents: 12500 },
        { tier: silver.name, cents: 9000 },
      ],
    },
  });
  return { marketId, slug: marketNameToSlug(name) };
}

function application(marketId: string, vendor: Vendor, day: number, tableChoice = 'full') {
  return approvedVendorApplication(marketId, vendor.email, {
    fullName: vendor.fullName,
    dates: DATES,
    tiers: TIERS,
    sections: SECTIONS,
    tableChoice,
    extra: { essential_business_name: vendor.business, category: vendor.category },
    submittedAt: `2026-11-0${day}T18:00:00.000Z`,
  });
}

function applicationsInEveryStatus(marketId: string, reviewerId: string) {
  const reviewer = { user_id: reviewerId, email: KEY_SCREENS_ORGANIZER.email };
  return APPLICANTS.map((applicant, index) => {
    const { status } = applicant;
    const decided = status !== 'open' && status !== 'under_review';
    return {
      ...application(marketId, applicant, index + 2),
      status,
      ...(decided ? { verdict_by: { kind: 'person', ...reviewer }, verdict_at: REVIEWED_AT } : {}),
      ...(status === 'needs_follow_up' ? { follow_up_owner: reviewer } : {}),
    };
  });
}

async function pay(
  request: APIRequestContext,
  marketId: string,
  vendor: Vendor,
  centsFor: (owedCents: number) => number,
): Promise<void> {
  const account = `${BACKEND_URL}/markets/${marketId}/payments/${vendor.email}`;
  const { owedCents } = await answered<{ owedCents: number }>(await request.get(account));
  await answered(
    await request.post(account, {
      data: { cents: centsFor(owedCents), method: 'e-transfer', paidOn: PAID_ON },
    }),
  );
}

async function runTheMarket(request: APIRequestContext, marketId: string): Promise<void> {
  const move = (toPhase: string) =>
    transitionMarket(request, BACKEND_URL, KEY_SCREENS_ORGANIZER.email, marketId, toPhase);
  insertApplications([
    application(marketId, HALF_TABLE_VENDOR, 2, 'half'),
    application(marketId, PART_PAID_VENDOR, 3),
    application(marketId, UNPAID_VENDOR, 4),
  ]);
  await move('applications');
  await move('assignment');
  await assignAndPublish(request, BACKEND_URL, KEY_SCREENS_ORGANIZER.email, marketId);
  await pay(request, marketId, HALF_TABLE_VENDOR, (owedCents) => owedCents);
  await pay(request, marketId, PART_PAID_VENDOR, () => PART_PAYMENT_CENTS);
}

export async function seedTheKeyScreens(request: APIRequestContext): Promise<KeyScreensMarkets> {
  const { email, password } = KEY_SCREENS_ORGANIZER;
  ensureVerifiedUser(email, password);
  const organizerId = await loginViaApi(request, BACKEND_URL, email, password);
  const orgId = await approvedOrganization(request);
  await deleteTheLastRunsMarkets(request, orgId);

  const takingApplications = await plannedMarket(request, orgId, TAKING_APPLICATIONS);
  insertApplications(applicationsInEveryStatus(takingApplications.marketId, organizerId));
  await transitionMarket(request, BACKEND_URL, email, takingApplications.marketId, 'applications');

  const running = await plannedMarket(request, orgId, RUNNING);
  await runTheMarket(request, running.marketId);

  return { takingApplications, running };
}
