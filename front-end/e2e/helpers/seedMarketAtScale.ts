import { expect, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';
import { planSetupObject, seedApplicantMarket } from './seedApplicantMarket';
import { transitionMarket } from './seedPhaseMarket';

export const MARKET_AT_SCALE_DOMAIN = 'market-at-scale.test';

const APPLICATIONS = 120;
const REJECTED = 10;
const DATE = '2099-08-01';
const TIERS = ['Gold', 'Silver'];
const SECTIONS = [
  { name: 'Example Gold Hall', tier: 0, count: 31 },
  { name: 'Example Silver Hall', tier: 1, count: 28 },
];

const FAMILIES = [
  'Ashgrove',
  'Birchwell',
  'Copperfen',
  'Dunmarrow',
  'Eldermoor',
  'Fernhollow',
  'Greywick',
  'Hazelmere',
  'Ironbrook',
  'Juniperly',
];
const PREFERRED_EVERY = 10;
const PRICING = {
  currency: 'CAD',
  halfTablePercent: 50,
  everyoneElse: [
    { tier: TIERS[0], cents: 3500 },
    { tier: TIERS[1], cents: 3000 },
  ],
};

export interface ApplicantAtScale {
  email: string;
  fullName: string;
  preferredName: string | null;
  shownName: string;
  paysCents: number;
}

export interface MarketAtScaleSeed {
  marketId: string;
  marketName: string;
  applicants: ApplicantAtScale[];
  date: string;
  sections: { name: string; count: number }[];
  counts: {
    applications: number;
    undecidedOrApproved: number;
    rejected: number;
  };
}

function applicantAtScale(n: number): ApplicantAtScale {
  const number = String(n).padStart(3, '0');
  const family = FAMILIES[(n - 1) % FAMILIES.length]!;
  const fullName = `Applicant${number} ${family}`;
  const preferredName = n % PREFERRED_EVERY === 0 ? `Goesby${number}` : null;
  return {
    email: `vendor-${number}@${MARKET_AT_SCALE_DOMAIN}`,
    fullName,
    preferredName,
    shownName: preferredName ?? fullName,
    paysCents: n * 100,
  };
}

const HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Goes by',
  'Business name',
  'Which days can you attend?',
  'Which tiers will you accept?',
  'Full or half table?',
  'Rank the sections',
];
const MAPPING = {
  submitted_at: 0,
  applicant_email: 1,
  essential_full_name: 2,
  essential_preferred_name: 3,
  business_name: 4,
  essential_available_dates: 5,
  essential_tier_preference: 6,
  essential_table_choice: 7,
  essential_section_ranking: 8,
};

function exportRow(applicant: ApplicantAtScale, at: number): string {
  const minutes = String(at % 60).padStart(2, '0');
  const hours = String(9 + Math.floor(at / 60)).padStart(2, '0');
  return [
    `2026/05/02 ${hours}:${minutes}:00`,
    applicant.email,
    applicant.fullName,
    applicant.preferredName ?? '',
    `Stall of ${applicant.fullName}`,
    DATE,
    `"${TIERS.join(', ')}"`,
    'full',
    `"${SECTIONS.map(({ name }) => name).join(', ')}"`,
  ].join(',');
}

interface ListedApplication {
  id: string;
  applicantEmail: string;
  status: string;
  verdictAt?: string | null;
  updatedAt?: string;
}

async function give(
  request: APIRequestContext,
  marketId: string,
  applications: ListedApplication[],
  status: string,
): Promise<void> {
  const res = await request.post(`${BACKEND_URL}/markets/${marketId}/applications/verdicts`, {
    data: {
      status,
      applications: applications.map((application) => ({
        id: application.id,
        seen: {
          status: application.status,
          verdictAt: application.verdictAt ?? null,
          updatedAt: application.updatedAt,
        },
      })),
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { written, skipped } = (await res.json()) as { written: string[]; skipped: unknown[] };
  expect(skipped, `a verdict of ${status} was skipped`).toEqual([]);
  expect(written).toHaveLength(applications.length);
}

export async function seedMarketAtScale(
  request: APIRequestContext,
  { assign = true, pays = false }: { assign?: boolean; pays?: boolean } = {},
): Promise<MarketAtScaleSeed> {
  const seed = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    {
      intakeMode: 'csv',
      setupObject: {
        ...planSetupObject([DATE]),
        tiers: TIERS.map((name, id) => ({ id, name })),
        sections: SECTIONS.map(({ name, tier, count }) => ({
          name,
          location: { name: 'Indoors' },
          tier: { id: tier, name: TIERS[tier] },
          count,
        })),
        ...(pays ? { pricing: PRICING } : {}),
      },
      fields: [
        {
          key: 'business_name',
          label: 'Business name',
          type: 'text',
          required: true,
          options: [],
          order: 0,
        },
      ],
    },
  );
  const { marketId } = seed;

  const applicants = Array.from({ length: APPLICATIONS }, (_, at) => applicantAtScale(at + 1));
  const imported = await request.post(`${BACKEND_URL}/markets/${marketId}/applications/import`, {
    data: {
      csvContent: [HEADERS.join(','), ...applicants.map(exportRow)].join('\n'),
      mapping: MAPPING,
    },
  });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const { created, failures } = (await imported.json()) as {
    created: number;
    failures: unknown[];
  };
  expect(failures, 'the import refused a row').toEqual([]);
  expect(created).toBe(APPLICATIONS);

  const listed = await request.get(`${BACKEND_URL}/markets/${marketId}/applications`);
  expect(listed.ok(), await listed.text()).toBeTruthy();
  const { applications } = (await listed.json()) as { applications: ListedApplication[] };
  const byAddress = new Map(applications.map((one) => [one.applicantEmail, one]));
  const inOrder = applicants.map(({ email }) => byAddress.get(email)!);
  const kept = inOrder.slice(0, APPLICATIONS - REJECTED);
  await give(request, marketId, inOrder.slice(APPLICATIONS - REJECTED), 'reviewer_rejected');

  if (assign) {
    await give(request, marketId, kept, 'reviewer_approved');
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'assignment');
    const ran = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
    expect(ran.ok(), await ran.text()).toBeTruthy();
  }

  if (pays) {
    for (const { email, paysCents } of applicants) {
      const paid = await request.post(`${BACKEND_URL}/markets/${marketId}/payments/${email}`, {
        data: { cents: paysCents, method: 'e-transfer', paidOn: '2026-05-03', note: '' },
      });
      expect(paid.ok(), await paid.text()).toBeTruthy();
    }
  }

  return {
    marketId,
    marketName: seed.marketName,
    applicants,
    date: DATE,
    sections: SECTIONS.map(({ name, count }) => ({ name, count })),
    counts: {
      applications: APPLICATIONS,
      undecidedOrApproved: kept.length,
      rejected: REJECTED,
    },
  };
}
