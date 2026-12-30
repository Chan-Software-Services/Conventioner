import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { mongoEval } from './mongo';
import {
  approvedVendorApplication,
  clearApplicationAnswers,
  insertApplications,
} from './seedApplication';
import { seedDraftMarket } from './seedDraftMarket';
import { decideReviewSetup } from './decideReviewSetup';
import {
  connectToFakeDiscord,
  fakeDiscordId,
  recordRoleRun,
  type RoleRunOutcome,
} from './fakeDiscord';
import { transitionMarket } from './seedPhaseMarket';
import { ensureOrganizationAdmin, grantMarketRole, placeInOrganization } from './grantMarketRole';
import {
  ensureTestOrgAuthenticated,
  loginViaApi,
  marketNameToSlug,
  recordCheckIns,
  seedLayout,
  seedSettledLayout,
  UPPER_HALL_TABLES,
  UPPER_HALL_ZONES,
  seedPublishedMarketWithAssignments,
  type SeededLayout,
} from './seeds';
import { seedMarketDayMap, type SeededMarketDayMap } from './seedMarketDayMap';
import { uniqueMarketName } from './uniqueName';
import { ensureVerifiedUser } from './verifiedUser';
import { withStackLock } from './stackLock';
import { askToConnect, exchangeCode } from './connectAnApp';
import { seedFakeClientDocument } from './fakeClientDocument';
import { invitationsWaitingFor, inviteToMarket, inviteToOrganization } from './invitations';
import { saveApplicationForm } from './saveApplicationForm';
import {
  ensureApprovalClub,
  ensureApprovedNewcomer,
  type ApprovalClub,
  type ApprovedNewcomer,
} from './approvalLink';

export interface SeededMarket {
  marketId: string;
  marketName: string;
  marketSlug: string;
}

export interface TheScreensSeed {
  draft: SeededMarket;
  layout: SeededLayout;
  laidOut: SeededLayout;
  settled: SeededLayout;
  open: SeededMarket;
  closed: SeededMarket;
  review: SeededMarket;
  dealt: SeededMarket & { reviewer: string };
  assignment: SeededMarket;
  big: SeededMarket;
  rules: SeededMarket;
  longSection: SeededMarket;
  roleReport: SeededMarket;
  dayMap: SeededMarket & SeededMarketDayMap;
  archived: SeededMarket;
  csv: SeededMarket;
  csvDraft: SeededMarket;
  csvFirst: SeededMarket;
  applicant: { email: string };
  organization: { name: string };
  organizationMarket: SeededMarket;
  approvalClub: ApprovalClub;
  approvedNewcomer: ApprovedNewcomer;
}

export const MARKET_DATES = ['2099-08-01', '2099-08-08', '2099-08-15', '2099-08-22'];
const TIERS = ['Gold', 'Silver', 'Community'];
const INDOORS = 'Indoors - the old cannery warehouse';
const OUTDOORS = 'Outdoors - the courtyard';
const SECTIONS = ['Main Hall', 'Mezzanine and the long gallery by the loading doors', 'Courtyard'];
const CATEGORIES = [
  'Ceramics and pottery',
  'Prints, zines and illustration',
  'Jewellery',
  'Food and drink (pre-packaged only)',
  'Textiles',
];

function plan(dates: string[] = MARKET_DATES) {
  return {
    priority: [],
    marketDates: dates.map((date) => ({ date })),
    tiers: TIERS.map((name, id) => ({ id, name })),
    locations: [{ name: INDOORS }, { name: OUTDOORS }],
    sections: [
      { name: SECTIONS[0], location: { name: INDOORS }, tier: { id: 0, name: 'Gold' }, count: 12 },
      {
        name: SECTIONS[1],
        location: { name: INDOORS },
        tier: { id: 1, name: 'Silver' },
        count: 10,
      },
      {
        name: SECTIONS[2],
        location: { name: OUTDOORS },
        tier: { id: 2, name: 'Community' },
        count: 8,
      },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
    floorplans: [
      {
        tableTypes: ['Full Table', 'Half Table'].map((name) => ({
          name,
          widthMm: 1800,
          heightMm: 800,
          maxCapacity: 2,
        })),
      },
    ],
  };
}

const FIELDS = [
  {
    key: 'business_name',
    label: 'Business name',
    type: 'text',
    required: true,
    options: [],
    order: 0,
  },
  {
    key: 'product_type',
    label:
      'What will you be selling at the market, and roughly what price range do your items fall into?',
    type: 'text',
    required: true,
    options: [],
    order: 1,
  },
  {
    key: 'category',
    label: 'Category',
    type: 'select',
    required: true,
    options: CATEGORIES,
    order: 2,
  },
  {
    key: 'portfolio',
    label: 'Portfolio or shop link',
    type: 'text',
    required: false,
    options: [],
    order: 3,
  },
];

const BUSINESSES = [
  'Alexandria Montgomery-Featherstonehaugh Ceramics and Handmade Stoneware Studio',
  'Bob Prints',
  'The Very Small Zine Press of East Example Collective',
  'Kiln & Co.',
  'Wildflower Apothecary: Small-batch Soaps, Salves and Botanical Candles',
];

function answers(i: number) {
  return {
    business_name: BUSINESSES[i % BUSINESSES.length] + (i >= BUSINESSES.length ? ` ${i}` : ''),
    product_type:
      i % 3 === 0
        ? 'Wheel-thrown mugs, bowls and planters in speckled glazes, priced between twenty and one hundred and twenty dollars'
        : 'Prints',
    category: CATEGORIES[i % CATEGORIES.length],
    portfolio:
      i % 2 === 0 ? `https://www.instagram.com/vendor_${i}_with_a_rather_long_handle_name` : '',
  };
}

function longName(prefix: string): string {
  const unique = uniqueMarketName('');
  return prefix.slice(0, 70 - unique.length) + unique;
}

async function createMarket(
  api: APIRequestContext,
  backend: string,
  email: string,
  name: string,
  setupObject: Record<string, unknown>,
  intakeMode: 'csv' | 'form' = 'form',
  organizationId?: string,
): Promise<SeededMarket> {
  const orgId = organizationId ?? (await ensureTestOrgAuthenticated(api, backend));
  const res = await api.post(`${backend}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      intakeMode,
      setupObject,
    },
  });
  if (!res.ok()) throw new Error(`Market creation failed: ${res.status()} ${await res.text()}`);
  const { market_id: marketId } = (await res.json()) as { market_id: string };
  await saveApplicationForm(api, backend, marketId, { fields: FIELDS });
  await decideReviewSetup(api, backend, marketId);
  return { marketId, marketName: name, marketSlug: marketNameToSlug(name) };
}

async function walk(
  api: APIRequestContext,
  backend: string,
  email: string,
  marketId: string,
  phases: string[],
): Promise<void> {
  for (const phase of phases) await transitionMarket(api, backend, email, marketId, phase);
}

const UP_TO_ASSIGNMENT = ['applications', 'assignment'];

export const SCREENS_EDITOR = {
  email: 'e2e-screens-editor@example.com',
  password: 'e2epassword123',
};

export const SCREENS_INVITEE = {
  email: 'e2e-screens-invitee@example.com',
  password: 'e2epassword123',
};

async function invitationsForTheInvitee(
  api: APIRequestContext,
  marketId: string,
  organizationId: string,
): Promise<void> {
  ensureVerifiedUser(SCREENS_INVITEE.email, SCREENS_INVITEE.password);
  const waiting = await invitationsWaitingFor(SCREENS_INVITEE);
  if (!waiting.some((invitation) => invitation.kind === 'market')) {
    await inviteToMarket(api, marketId, SCREENS_INVITEE.email, 'editor');
  }
  if (!waiting.some((invitation) => invitation.kind === 'organization')) {
    await inviteToOrganization(api, organizationId, SCREENS_INVITEE.email, 'member');
  }
}

async function twoInvitationsWaiting(api: APIRequestContext, marketId: string): Promise<void> {
  const stamp = Date.now();
  await inviteToMarket(
    api,
    marketId,
    `e2e-screens-invited-organizer-${stamp}@riverside-makers.example.test`,
    'admin',
  );
  await inviteToMarket(api, marketId, `e2e-screens-invited-${stamp}@example.test`, 'viewer');
}

async function anAdminInvitationWaiting(
  api: APIRequestContext,
  backend: string,
  organizationId: string,
): Promise<void> {
  const listed = await api.get(`${backend}/organizations/${organizationId}/invitations`);
  if (!listed.ok()) {
    throw new Error(`Invitations read failed: ${listed.status()} ${await listed.text()}`);
  }
  const { invitations } = (await listed.json()) as { invitations: Array<{ role: string }> };
  if (invitations.some((invitation) => invitation.role === 'admin')) return;
  await inviteToOrganization(
    api,
    organizationId,
    `e2e-screens-invited-admin-${Date.now()}@riverside-makers.example.test`,
    'admin',
  );
}

const DEALT_REVIEWER = 'e2e-screens-reviewer@example.com';
const DEALT_REVIEWER_PASSWORD = 'e2epassword123';
const DEALT_REVIEWER_ACCOUNT = { email: DEALT_REVIEWER, password: DEALT_REVIEWER_PASSWORD };
const UNDECIDED = ['open', 'under_review'];

interface Person {
  user_id: string;
  email: string;
}

function personOf(email: string): Person {
  const id = mongoEval(`print(db.users.findOne({ email: ${JSON.stringify(email)} }).id)`);
  if (!id || id === 'undefined') throw new Error(`No user id stored for ${email}`);
  return { user_id: id, email };
}

async function dealtMarket(
  api: APIRequestContext,
  backend: string,
  organizer: Person,
  dates: string[],
): Promise<SeededMarket & { reviewer: string }> {
  const { email } = organizer;
  ensureVerifiedUser(DEALT_REVIEWER, DEALT_REVIEWER_PASSWORD);
  const other = personOf(DEALT_REVIEWER);
  const market = await createMarket(
    api,
    backend,
    email,
    uniqueMarketName('Harbour Divided Market'),
    plan(dates),
  );
  const at = `${backend}/markets/${market.marketId}`;
  await grantMarketRole(api, market.marketId, DEALT_REVIEWER_ACCOUNT, 'viewer');
  const chosen = await api.put(`${at}/reviewers`, {
    data: { reviewers: [email, DEALT_REVIEWER] },
  });
  if (!chosen.ok()) throw new Error(`Choosing failed: ${chosen.status()} ${await chosen.text()}`);
  insertApplications(
    applicationsInEveryState(market.marketId, organizer, dates).map((application, i) => ({
      ...application,
      reviewer: UNDECIDED.includes(application.status) || i % 2 ? other : organizer,
    })),
  );
  await walk(api, backend, email, market.marketId, ['applications']);
  return { ...market, reviewer: DEALT_REVIEWER };
}

export const FIRST_IMPORT = (() => {
  const columns: [string, string | null][] = [
    ['Timestamp', null],
    ['Email Address', null],
    ['Full Legal Name', 'essential_full_name'],
    ['Which days can you attend?', 'essential_available_dates'],
    ['How many days do you want?', 'essential_max_dates'],
    ['Which tiers will you accept?', 'essential_tier_preference'],
    ['Full or half table?', 'essential_table_choice'],
    ['Rank the sections', 'essential_section_ranking'],
    ['Business name', 'business_name'],
    [FIELDS[1].label, 'product_type'],
    ['Category', 'category'],
  ];
  const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
  const rows = [0, 1, 2].map((i) =>
    [
      `2026/05/0${i + 1} 9:1${i}:00`,
      `first-import${i}@example.com`,
      `Applicant Number ${i} Featherstonehaugh-Montgomery`,
      MARKET_DATES[0],
      '1',
      TIERS[i % TIERS.length],
      i % 2 ? 'half' : 'full',
      SECTIONS.join(', '),
      ...Object.values(answers(i)).slice(0, 3),
    ]
      .map(quoted)
      .join(','),
  );
  const headers = columns.map(([header]) => header);
  return {
    headers,
    mapping: Object.fromEntries(
      columns.flatMap(([header, key]) => (key ? [[header, key] as const] : [])),
    ) as Record<string, string>,
    csv: [headers.map(quoted).join(','), ...rows].join('\n'),
  };
})();

export const LATER_IMPORT = (() => {
  const grid = ['Tiers [The first Saturday]', 'Tiers [The second Saturday]'];
  const saved: Record<string, string[]> = {
    applicant_email: ['Email Address'],
    submitted_at: ['Timestamp'],
    essential_full_name: ['Full Legal Name'],
    essential_available_dates: ['Which days can you attend?'],
    essential_max_dates: ['How many days do you want?'],
    essential_tier_preference: grid,
    essential_table_choice: ['Full or half table?'],
    essential_section_ranking: ['Rank the sections'],
    business_name: ['Business name'],
    product_type: [FIELDS[1].label],
    category: ['Category'],
  };
  const headers = [...Object.values(saved).flat(), 'A column new since the last import'];
  const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
  const row = [
    'later-import@example.com',
    '2026/05/04 9:10:00',
    'Applicant Number 3 Featherstonehaugh-Montgomery',
    'A day the plan never had',
    '1',
    TIERS[0]!,
    TIERS[1]!,
    'full',
    SECTIONS.join(', '),
    ...Object.values(answers(3)).slice(0, 2),
    'A category the form never had',
    'Anything',
  ];
  return {
    saved: { targets: saved, headers: headers.slice(0, -1), resolutions: {} },
    csv: [headers.map(quoted).join(','), row.map(quoted).join(',')].join('\n'),
  };
})();

async function firstImportMarket(
  api: APIRequestContext,
  backend: string,
  email: string,
  dates: string[],
): Promise<SeededMarket> {
  ensureVerifiedUser(DEALT_REVIEWER, DEALT_REVIEWER_PASSWORD);
  const market = await createMarket(
    api,
    backend,
    email,
    uniqueMarketName('First Import Market'),
    plan(dates),
    'csv',
  );
  await grantMarketRole(api, market.marketId, DEALT_REVIEWER_ACCOUNT, 'viewer');
  return market;
}

const ORGANIZATION_NAME =
  'The Harbour Makers and Artisans Collective of the Old Cannery Waterfront';
const ORGANIZATION_MEMBER = 'e2e-screens-organization-member@example.com';
const ORGANIZATION_MEMBER_PASSWORD = 'e2epassword123';

async function organizationWithPeople(
  api: APIRequestContext,
  backend: string,
): Promise<{ id: string; name: string }> {
  ensureVerifiedUser(DEALT_REVIEWER, DEALT_REVIEWER_PASSWORD);
  ensureVerifiedUser(ORGANIZATION_MEMBER, ORGANIZATION_MEMBER_PASSWORD);
  type Listed = {
    id: string;
    name: string;
    userRole?: string;
    memberPeople?: { email: string }[];
  };
  const mine = async () => {
    const res = await api.get(`${backend}/organizations`);
    if (!res.ok()) throw new Error(`Organization list failed: ${res.status()} ${await res.text()}`);
    const { organizations = [] } = (await res.json()) as { organizations?: Listed[] };
    return organizations.find((o) => o.name === ORGANIZATION_NAME && o.userRole === 'owner');
  };
  let org = await mine();
  if (!org) {
    const made = await api.post(`${backend}/organizations`, { data: { name: ORGANIZATION_NAME } });
    if (!made.ok()) throw new Error(`Organization failed: ${made.status()} ${await made.text()}`);
    org = (await mine())!;
  }
  await ensureOrganizationAdmin(api, backend, org.id, DEALT_REVIEWER_ACCOUNT);
  if (!org.memberPeople?.some((member) => member.email === ORGANIZATION_MEMBER)) {
    await placeInOrganization(
      api,
      org.id,
      { email: ORGANIZATION_MEMBER, password: ORGANIZATION_MEMBER_PASSWORD },
      'member',
    );
  }
  return { id: org.id, name: ORGANIZATION_NAME };
}

async function organizationMarket(
  api: APIRequestContext,
  backend: string,
  email: string,
  organizationId: string,
): Promise<SeededMarket> {
  const market = await createMarket(
    api,
    backend,
    email,
    uniqueMarketName('Waterfront Market'),
    plan(['2099-12-31']),
    'form',
    organizationId,
  );
  await grantMarketRole(api, market.marketId, DEALT_REVIEWER_ACCOUNT, 'editor');
  return market;
}

function applicationsInEveryState(marketId: string, reviewer: Person, dates: string[]) {
  const statuses = [
    'open',
    'open',
    'under_review',
    'needs_follow_up',
    'reviewer_approved',
    'reviewer_rejected',
  ];
  const now = new Date().toISOString();
  return Array.from({ length: 40 }, (_, i) => {
    const status = statuses[i % statuses.length];
    const base = approvedVendorApplication(marketId, `applicant${i}@example.com`, {
      dates,
      tiers: ['Gold', 'Silver'],
      sections: SECTIONS,
      fullName: `Applicant Number ${i} Featherstonehaugh-Montgomery`,
      extra: answers(i),
    });
    const by = { kind: 'person', ...reviewer };
    const marked = ['needs_follow_up', 'reviewer_approved', 'reviewer_rejected'].includes(status);
    return {
      ...base,
      status,
      ...(marked ? { verdict_by: by, verdict_at: now } : {}),
      ...(status === 'needs_follow_up' ? { follow_up_owner: reviewer } : {}),
    };
  });
}

function manyVendors(marketId: string, prefix: string, count: number, dates: string[]) {
  return Array.from({ length: count }, (_, i) =>
    approvedVendorApplication(marketId, `${prefix}${i}@example.com`, {
      dates: dates.slice(0, Math.min(dates.length, 2 + (i % 3))),
      tiers: [TIERS[i % TIERS.length]],
      sections: SECTIONS,
      tableChoice: i % 4 === 0 ? 'half' : 'full',
      fullName: i % 5 === 0 ? `Maximilian Alexander Featherstonehaugh-Montgomery ${i}` : undefined,
      extra: answers(i),
    }),
  );
}

function appliedOverDays<T extends { submitted_at: string; updated_at: string }>(
  applications: T[],
): T[] {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  return applications.map((application, i) => {
    const daysBack = i < applications.length * 0.6 ? i % 4 : 6 + ((i * 5) % 13);
    const at = new Date(noon.getTime() - daysBack * 86_400_000).toISOString();
    return { ...application, submitted_at: at, updated_at: at };
  });
}

const RULES = [
  { id: 1, target: 'category', ordering: CATEGORIES, direction: null },
  { id: 2, target: 'application.submitted_at', ordering: [], direction: 'ascending' },
];

function roleRunOf(applicationIds: string[]): RoleRunOutcome[] {
  const held =
    'Conventioner ran out of its time with Discord before it reached these vendors. Run it again ' +
    'to give them the role.';
  const refused =
    'Conventioner’s role is below this one, or may not manage roles. In Discord, open Server ' +
    'Settings, then Roles, and drag the Conventioner role above it.';
  const outcomes: Pick<RoleRunOutcome, 'outcome' | 'reason'>[] = [
    { outcome: 'given', reason: null },
    { outcome: 'already_had', reason: null },
    { outcome: 'not_found', reason: null },
    { outcome: 'no_username', reason: null },
    { outcome: 'not_yet', reason: held },
    { outcome: 'failed', reason: refused },
  ];
  return [...applicationIds, 'an-application-since-removed'].map((applicationId, i) => ({
    applicationId,
    ...outcomes[i % outcomes.length],
  }));
}

export async function assignAndPublish(
  api: APIRequestContext,
  backend: string,
  email: string,
  marketId: string,
): Promise<void> {
  const assign = await api.post(`${backend}/markets/${marketId}/assignment`);
  if (!assign.ok()) throw new Error(`Assign failed: ${assign.status()} ${await assign.text()}`);
  const pub = await api.post(`${backend}/markets/${marketId}/publish-results`);
  if (!pub.ok()) throw new Error(`Publish failed: ${pub.status()} ${await pub.text()}`);
  await transitionMarket(api, backend, email, marketId, 'market_days');
}

async function checkInHalfOfTheFirstDay(
  api: APIRequestContext,
  backend: string,
  marketId: string,
  email: string,
): Promise<void> {
  const res = await api.get(`${backend}/markets/${marketId}/attendance`);
  if (!res.ok()) throw new Error(`Roster failed: ${res.status()} ${await res.text()}`);
  const { dates, roster } = (await res.json()) as {
    dates: string[];
    roster: { date: string; vendorEmail: string }[];
  };
  const firstDay = roster.filter((row) => row.date === dates[0]);
  recordCheckIns(marketId, firstDay.slice(0, Math.ceil(firstDay.length / 2)), email);
}

export const SCREENS_APP_OWNER = {
  email: 'e2e-screens-app-owner@example.com',
  password: 'e2epassword123',
};

async function ensureConnectedApp(backend: string): Promise<void> {
  ensureVerifiedUser(SCREENS_APP_OWNER.email, SCREENS_APP_OWNER.password);
  seedFakeClientDocument();
  const owner = await playwrightRequest.newContext();
  try {
    await loginViaApi(owner, backend, SCREENS_APP_OWNER.email, SCREENS_APP_OWNER.password);
    const held = await owner.get(`${backend}/connected-apps`);
    if (!held.ok()) throw new Error(`Connected apps failed: ${held.status()} ${await held.text()}`);
    if (((await held.json()) as unknown[]).length > 0) return;
    const asked = await askToConnect(owner, backend, {
      scope: 'markets:read markets:write offline_access',
      state: 'the-screens',
    });
    const allowed = await owner.post(`${backend}/oauth/requests/${asked.requestId}/allow`, {
      data: { changes: true },
    });
    if (!allowed.ok()) throw new Error(`Allow failed: ${allowed.status()} ${await allowed.text()}`);
    const { redirect } = (await allowed.json()) as { redirect: string };
    await exchangeCode(owner, backend, asked, new URL(redirect).searchParams.get('code')!);
  } finally {
    await owner.dispose();
  }
}

export async function seedTheScreens(
  api: APIRequestContext,
  backend: string,
  email: string,
  password: string,
): Promise<TheScreensSeed> {
  const organizer = { user_id: await loginViaApi(api, backend, email, password), email };
  const two = MARKET_DATES.slice(0, 2);

  const draft = await createMarket(
    api,
    backend,
    email,
    longName('The Riverside Twilight Makers and Artisans Night Market'),
    plan(),
  );

  const withApplications = async (prefix: string, intakeMode: 'csv' | 'form') => {
    const market = await createMarket(
      api,
      backend,
      email,
      uniqueMarketName(prefix),
      plan(two),
      intakeMode,
    );
    insertApplications(applicationsInEveryState(market.marketId, organizer, two));
    await walk(api, backend, email, market.marketId, ['applications']);
    return market;
  };
  const open = await withApplications('Harbour Night Market', 'form');
  const closed = await withApplications('Harbour Closed Market', 'form');
  clearApplicationAnswers(closed.marketId, 'applicant0@example.com');
  const stop = await api.post(`${backend}/markets/${closed.marketId}/applications-stopped`, {
    data: { stopped: true },
  });
  if (!stop.ok()) throw new Error(`Stopping failed: ${stop.status()} ${await stop.text()}`);
  const review = await withApplications('Harbour Review Market', 'csv');
  const highlights = await api.put(`${backend}/markets/${review.marketId}/review-highlights`, {
    data: { keys: ['business_name', 'category'] },
  });
  if (!highlights.ok()) {
    throw new Error(`Marking highlights failed: ${highlights.status()} ${await highlights.text()}`);
  }
  const dealt = await dealtMarket(api, backend, organizer, two);

  const assignment = await createMarket(api, backend, email, uniqueMarketName('Winter Lantern'), {
    ...plan(two),
    priority: RULES,
  });
  insertApplications(manyVendors(assignment.marketId, 'lantern', 12, two));
  await walk(api, backend, email, assignment.marketId, UP_TO_ASSIGNMENT);

  const big = await createMarket(
    api,
    backend,
    email,
    longName('Fall Makers Fair at the Old Cannery Warehouse District'),
    plan(),
  );
  insertApplications(appliedOverDays(manyVendors(big.marketId, 'vendor', 36, MARKET_DATES)));
  await walk(api, backend, email, big.marketId, UP_TO_ASSIGNMENT);
  await assignAndPublish(api, backend, email, big.marketId);
  ensureVerifiedUser(SCREENS_EDITOR.email, SCREENS_EDITOR.password);
  await grantMarketRole(api, big.marketId, SCREENS_EDITOR, 'editor');

  const rules = await createMarket(api, backend, email, uniqueMarketName('Spring Rules'), {
    ...plan(two),
    priority: RULES,
    pricing: {
      currency: 'CAD',
      halfTablePercent: 50,
      everyoneElse: [
        { tier: 'Gold', cents: 12500 },
        { tier: 'Silver', cents: 9000 },
        { tier: 'Community', cents: 4000 },
      ],
    },
  });
  insertApplications(appliedOverDays(manyVendors(rules.marketId, 'rules', 8, two)));
  await walk(api, backend, email, rules.marketId, UP_TO_ASSIGNMENT);
  await assignAndPublish(api, backend, email, rules.marketId);
  await checkInHalfOfTheFirstDay(api, backend, rules.marketId, email);

  const planned = plan(two);
  const longSection = await createMarket(api, backend, email, uniqueMarketName('Long Section'), {
    ...planned,
    sections: planned.sections.map((section, at) =>
      at === 0 ? { ...section, count: 24 } : section,
    ),
  });
  insertApplications(manyVendors(longSection.marketId, 'longsection', 30, two));
  await walk(api, backend, email, longSection.marketId, UP_TO_ASSIGNMENT);
  const ran = await api.post(`${backend}/markets/${longSection.marketId}/assignment`);
  if (!ran.ok()) throw new Error(`Assign failed: ${ran.status()} ${await ran.text()}`);

  const roleReport = await createMarket(
    api,
    backend,
    email,
    uniqueMarketName('Role Report'),
    plan(two),
  );
  const reported = manyVendors(roleReport.marketId, 'reported', 30, two);
  insertApplications(reported);
  await walk(api, backend, email, roleReport.marketId, UP_TO_ASSIGNMENT);
  await assignAndPublish(api, backend, email, roleReport.marketId);
  const roleName = 'Vendor at the Fall Makers Fair in the Old Cannery Warehouse District, 2026';
  connectToFakeDiscord(roleReport.marketId, {
    guildId: fakeDiscordId(),
    guildName: 'Riverside Makers',
    roleId: fakeDiscordId(),
    roleName,
  });
  recordRoleRun(roleReport.marketId, roleName, roleRunOf(reported.map(({ id }) => id)));

  const mapped = await seedMarketDayMap(api, backend, email, password, { publicMap: true });
  const dayMap = { ...mapped, marketSlug: mapped.slug };

  const archived = await seedPublishedMarketWithAssignments(api, backend, email, password);
  await transitionMarket(api, backend, email, archived.marketId, 'archived');

  const csv = await createMarket(
    api,
    backend,
    email,
    uniqueMarketName('Import Market'),
    plan(two),
    'csv',
  );
  insertApplications(manyVendors(csv.marketId, 'imported', 4, two));
  await walk(api, backend, email, csv.marketId, ['applications']);
  mongoEval(
    `db.markets.updateOne({ id: ${JSON.stringify(csv.marketId)} }, { $set: { importMapping: ${JSON.stringify(
      LATER_IMPORT.saved,
    )} } })`,
  );
  const { marketId, marketName } = await seedDraftMarket(api, backend, email, password, {
    intakeMode: 'csv',
  });
  const csvDraft = { marketId, marketName, marketSlug: marketNameToSlug(marketName) };
  const csvFirst = await firstImportMarket(api, backend, email, two);

  const applicant = { email: 'applicant0@example.com' };
  const { id: organizationId, ...organization } = await withStackLock(
    'the screens organization',
    async () => {
      const shared = await organizationWithPeople(api, backend);
      await invitationsForTheInvitee(api, big.marketId, shared.id);
      await anAdminInvitationWaiting(api, backend, shared.id);
      return shared;
    },
  );
  const approvalClub = await withStackLock('the approval club', ensureApprovalClub);
  const approvedNewcomer = await withStackLock('the approved newcomer', ensureApprovedNewcomer);
  await withStackLock('the screens connected app', () => ensureConnectedApp(backend));
  const ofTheOrganization = await organizationMarket(api, backend, email, organizationId);
  await twoInvitationsWaiting(api, draft.marketId);

  const layout = await seedLayout(api, backend, email, password, { layout: true });
  const laidOut = await seedLayout(api, backend, email, password, {
    metresAcross: 30,
    tables: UPPER_HALL_TABLES,
    zones: UPPER_HALL_ZONES,
  });
  const settled = await seedSettledLayout(api, backend, email, password);

  return {
    draft,
    layout,
    laidOut,
    settled,
    open,
    closed,
    review,
    dealt,
    assignment,
    big,
    rules,
    longSection,
    roleReport,
    dayMap,
    archived,
    csv,
    csvDraft,
    csvFirst,
    applicant,
    organization,
    organizationMarket: ofTheOrganization,
    approvalClub,
    approvedNewcomer,
  };
}
