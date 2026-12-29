import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import type { APIRequestContext } from '@playwright/test';
import { approveOrganization } from './approveOrganization';
import { decideReviewSetup } from './decideReviewSetup';
import { mongoEval } from './mongo';
import { savePlan } from './savePlan';
import { withStackLock } from './stackLock';
import {
  approvedVendorApplication,
  insertApplications,
  seedApprovedVendor,
} from './seedApplication';
import { uniqueMarketName } from './uniqueName';
import { saveApplicationForm } from './saveApplicationForm';

export const SEED_MARKET_DATE = '2099-05-01';

export function recordCheckIns(
  marketId: string,
  checkIns: { vendorEmail: string; date: string }[],
  by: string,
): void {
  mongoEval(`
    const marketId = ${JSON.stringify(marketId)};
    const market = db.markets.findOne({ id: marketId }, { assignmentObject: 1 });
    const seats = (market.assignmentObject || {}).vendorAssignments || [];
    for (const one of ${JSON.stringify(checkIns)}) {
      const email = one.vendorEmail.toLowerCase();
      const seat = seats.find((row) => row.email.toLowerCase() === email && row.date === one.date);
      if (!seat) throw new Error('No seat for ' + email + ' on ' + one.date);
      db.attendance.insertOne({
        market_id: marketId, vendor_email: email, date: one.date, table_code: seat.tableCode,
        checked_in_at: new Date().toISOString(), checked_in_by: ${JSON.stringify(by)},
        checked_in_via: null,
      });
    }
  `);
}

export function completePlan(marketDate: string = SEED_MARKET_DATE, more: string[] = []) {
  return {
    priority: [],
    marketDates: [marketDate, ...more].map((date) => ({ date })),
    tiers: [{ id: 1, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      { name: 'Hall A', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count: 5 },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
  };
}

export interface SeedResult {
  marketId: string;
  userId: string;
  marketName: string;
  orgId: string;
}

export interface PublishedSeedResult extends SeedResult {
  marketSlug: string;
}

export async function publishResults(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  marketId: string,
): Promise<void> {
  const res = await request.post(`${baseURL}/markets/${marketId}/publish-results`);
  if (!res.ok()) {
    throw new Error(`Publishing results failed: ${res.status()} ${await res.text()}`);
  }
}

export async function allocateThenFreeEverySeat(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
): Promise<void> {
  const ran = await request.post(`${baseURL}/markets/${marketId}/assignment`);
  if (!ran.ok()) throw new Error(`Assignment run failed: ${ran.status()} ${await ran.text()}`);
  const { assignmentObject } = (await ran.json()) as {
    assignmentObject?: { vendorAssignments?: { email: string; date: string }[] };
  };
  const days = new Set(
    (assignmentObject?.vendorAssignments ?? []).map(({ email, date }) => `${email}\n${date}`),
  );
  for (const day of days) {
    const [email, date] = day.split('\n');
    const freed = await request.delete(`${baseURL}/markets/${marketId}/placements`, {
      data: { email, date, deductOwed: true },
    });
    if (!freed.ok()) throw new Error(`Freeing failed: ${freed.status()} ${await freed.text()}`);
  }
}

export function marketNameToSlug(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function loginViaApi(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
): Promise<string> {
  const loginRes = await request.post(`${baseURL}/login`, {
    data: { email, password },
    headers: { 'Content-Type': 'application/json' },
  });
  if (!loginRes.ok()) {
    throw new Error(`Login failed: ${loginRes.status()} ${await loginRes.text()}`);
  }
  const loginBody = (await loginRes.json()) as {
    user_data: { id: string; email: string };
  };
  return loginBody.user_data.id;
}

export async function ensureTestOrgAuthenticated(
  request: APIRequestContext,
  baseURL: string,
): Promise<string> {
  const first = async (): Promise<string | undefined> => {
    const orgsRes = await request.get(`${baseURL}/organizations`);
    if (!orgsRes.ok()) {
      throw new Error(`Organization list failed: ${orgsRes.status()} ${await orgsRes.text()}`);
    }
    const body = (await orgsRes.json()) as { organizations: { id: string }[] };
    return body.organizations?.[0]?.id;
  };
  const found = await first();
  if (found) return found;

  return withStackLock('the test organization', async () => {
    const madeMeanwhile = await first();
    if (madeMeanwhile) return madeMeanwhile;
    const createRes = await request.post(`${baseURL}/organizations`, {
      headers: {
        'Content-Type': 'application/json',
      },
      data: { name: 'E2E Test Org' },
    });
    if (!createRes.ok()) {
      throw new Error(`Test org creation failed: ${createRes.status()} ${await createRes.text()}`);
    }
    const createBody = (await createRes.json()) as { organization_id: string };
    await approveOrganization(createBody.organization_id);
    return createBody.organization_id;
  });
}

export async function removeFromOrganization(
  request: APIRequestContext,
  baseURL: string,
  orgId: string,
  email: string,
): Promise<void> {
  const orgs = await request.get(`${baseURL}/organizations`);
  if (!orgs.ok())
    throw new Error(`Organization list failed: ${orgs.status()} ${await orgs.text()}`);
  type Person = { userId: string; email: string };
  const { organizations = [] } = (await orgs.json()) as {
    organizations?: { id: string; adminPeople?: Person[]; memberPeople?: Person[] }[];
  };
  const org = organizations.find((o) => o.id === orgId);
  const person = [...(org?.adminPeople ?? []), ...(org?.memberPeople ?? [])].find(
    (p) => p.email === email,
  );
  if (!person) return;
  const removed = await request.delete(`${baseURL}/organizations/${orgId}/users/${person.userId}`);
  if (!removed.ok()) {
    throw new Error(`Removing ${email} from the organization failed: ${await removed.text()}`);
  }
}

export async function ensureTestOrgs(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  count: number,
): Promise<void> {
  await loginViaApi(request, baseURL, email, password);
  await withStackLock(`the organizations of ${email}`, async () => {
    const orgsRes = await request.get(`${baseURL}/organizations`);
    if (!orgsRes.ok()) {
      throw new Error(`Organization list failed: ${orgsRes.status()} ${await orgsRes.text()}`);
    }
    const { organizations = [] } = (await orgsRes.json()) as { organizations?: unknown[] };
    for (let n = organizations.length; n < count; n++) {
      const res = await request.post(`${baseURL}/organizations`, {
        headers: { 'Content-Type': 'application/json' },
        data: { name: `E2E Test Org ${n + 1} ${Date.now()}` },
      });
      if (!res.ok()) {
        throw new Error(`Test org creation failed: ${res.status()} ${await res.text()}`);
      }
      await approveOrganization(
        ((await res.json()) as { organization_id: string }).organization_id,
      );
    }
  });
}

export async function ensureTestOrg(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
): Promise<string> {
  await loginViaApi(request, baseURL, email, password);
  return ensureTestOrgAuthenticated(request, baseURL);
}

export const MINIMAL_APPLICATION_FORM = {
  fields: [
    {
      key: 'business_name',
      label: 'Business Name',
      type: 'text',
      required: false,
      options: [],
      order: 0,
    },
  ],
};

export async function seedMarketWithVendors(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: { name?: string; dates?: string[]; intakeMode?: 'csv' | 'form' } = {},
): Promise<SeedResult> {
  const [firstDate, ...moreDates] = options.dates ?? [SEED_MARKET_DATE];
  const userId = await loginViaApi(request, baseURL, email, password);
  const orgId = await ensureTestOrgAuthenticated(request, baseURL);

  const marketName = options.name ?? uniqueMarketName('E2E Market');
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: {
      'Content-Type': 'application/json',
    },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      setupObject: completePlan(firstDate, moreDates),
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await saveApplicationForm(request, baseURL, marketId, MINIMAL_APPLICATION_FORM);
  await decideReviewSetup(request, baseURL, marketId);

  for (const applicant of ['alice@example.com', 'bob@example.com']) {
    seedApprovedVendor(marketId, applicant, { dates: [firstDate, ...moreDates], tiers: ['Gold'] });
  }

  return { marketId, userId, marketName, orgId };
}

export async function seedPublishedMarketWithAssignments(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: {
    marketDate?: string;
    marketDates?: string[];
    intakeMode?: 'csv' | 'form';
    vendors?: string[];
    namePrefix?: string;
    sectionName?: string;
  } = {},
): Promise<PublishedSeedResult> {
  const marketDates = options.marketDates ?? [options.marketDate ?? SEED_MARKET_DATE];
  const vendors = options.vendors ?? ['alice@example.com', 'bob@example.com'];
  const userId = await loginViaApi(request, baseURL, email, password);
  const orgId = await ensureTestOrgAuthenticated(request, baseURL);

  const marketName = uniqueMarketName(options.namePrefix ?? 'E2E Published');
  const createRes = await request.post(`${baseURL}/markets`, {
    headers: {
      'Content-Type': 'application/json',
    },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await saveApplicationForm(request, baseURL, marketId, MINIMAL_APPLICATION_FORM);
  await decideReviewSetup(request, baseURL, marketId);

  insertApplications(
    vendors.map((applicant) =>
      approvedVendorApplication(marketId, applicant, { dates: marketDates, tiers: ['Gold'] }),
    ),
  );

  const setupObject = {
    priority: [],
    marketDates: marketDates.map((date) => ({ date })),
    tiers: [{ id: 0, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      {
        name: options.sectionName ?? 'A',
        location: { name: 'Main Hall' },
        tier: { id: 0, name: 'Gold' },
        count: Math.max(3, vendors.length),
      },
    ],
    assignmentOptions: {
      maxAssignmentsPerVendor: null,
      maxHalfTableProportionPerSection: null,
    },
    floorplans: null,
  };

  await savePlan(request, baseURL, email, marketId, setupObject);

  const marketSlug = marketNameToSlug(marketName);

  const transitionTo = async (toPhase: string) => {
    const res = await request.post(`${baseURL}/markets/${marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase },
    });
    if (!res.ok()) {
      throw new Error(`Transition to ${toPhase} failed: ${res.status()} ${await res.text()}`);
    }
  };

  for (const toPhase of ['applications', 'assignment']) {
    await transitionTo(toPhase);
  }

  const assignRes = await request.post(`${baseURL}/markets/${marketId}/assignment`);
  if (!assignRes.ok()) {
    throw new Error(`Assignment run failed: ${assignRes.status()} ${await assignRes.text()}`);
  }

  await publishResults(request, baseURL, email, marketId);

  await transitionTo('market_days');

  return { marketId, userId, marketName, orgId, marketSlug };
}

export const LAYOUT_FLOORPLAN_PATH = fileURLToPath(
  new URL('../fixtures/test-floorplan.png', import.meta.url),
);

export const SECOND_FLOORPLAN_PATH = fileURLToPath(
  new URL('../fixtures/test-floorplan-second.png', import.meta.url),
);

export const UPPER_HALL = { id: 'loc-upper-hall', name: 'Upper Hall' };
export const LOWER_HALL = { id: 'loc-lower-hall', name: 'Lower Hall' };

export interface SeededLayout {
  marketId: string;
  marketName: string;
  upper: typeof UPPER_HALL;
  lower: typeof LOWER_HALL;
  layout: { id: string; revision: number } | null;
}

export interface SeedTable {
  section: 'sec-gold' | 'sec-silver' | null;
  at: [number, number];
  rotation?: number;
}

export interface SeedZone {
  label: string;
  box: [number, number, number, number];
  rotation?: number;
}

export function seedRow(
  section: SeedTable['section'],
  from: [number, number],
  count: number,
  down = false,
): SeedTable[] {
  return Array.from({ length: count }, (_, i) => ({
    section,
    at: down ? [from[0], from[1] + i * 1830] : [from[0] + i * 1830, from[1]],
    rotation: down ? 90 : 0,
  }));
}

export const UPPER_HALL_TABLES: SeedTable[] = [
  ...seedRow('sec-gold', [1200, 4500], 9, true),
  ...seedRow('sec-gold', [3500, 1200], 4),
  ...seedRow('sec-silver', [10_000, 11_000], 6),
  { section: null, at: [24_000, 18_000], rotation: 30 },
];
export const UPPER_HALL_ZONES: SeedZone[] = [
  { label: 'Stage', box: [12_000, 600, 8000, 3000] },
  { label: '', box: [9000, 15_000, 600, 600] },
];
export const UPPER_HALL_SECTIONED_TABLES = UPPER_HALL_TABLES.filter((table) => table.section);

export interface StoredLayoutTable {
  id: string;
  sectionId: string | null;
  number: number | null;
  tableTypeId: string;
  xMm: number;
  yMm: number;
  rotation: number;
}

export async function storedLayoutTables(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
): Promise<StoredLayoutTable[]> {
  const read = await request.get(`${baseURL}/markets/${marketId}`);
  if (!read.ok()) throw new Error(`Market read failed: ${read.status()} ${await read.text()}`);
  const { market } = (await read.json()) as {
    market: { setupObject: { floorplans?: { tables: StoredLayoutTable[] }[] } };
  };
  return market.setupObject.floorplans?.[0]?.tables ?? [];
}

export async function seedLayout(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: {
    name?: string;
    layout?: boolean;
    metresAcross?: number;
    tables?: SeedTable[];
    zones?: SeedZone[];
    intakeMode?: 'csv' | 'form';
    marketDate?: string;
    hallNames?: { upper: string; lower: string };
  } = {},
): Promise<SeededLayout> {
  const upper = { ...UPPER_HALL, name: options.hallNames?.upper ?? UPPER_HALL.name };
  const lower = { ...LOWER_HALL, name: options.hallNames?.lower ?? LOWER_HALL.name };
  await loginViaApi(request, baseURL, email, password);
  const orgId = await ensureTestOrgAuthenticated(request, baseURL);
  const marketName = options.name ?? uniqueMarketName('Layout Market');
  const gold = { id: 1, name: 'Gold' };
  const silver = { id: 2, name: 'Silver' };
  const created = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      roles: { [email]: 'owner' },
      modificationList: [],
      assignmentObject: {},
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
      setupObject: {
        ...completePlan(options.marketDate),
        tiers: [gold, silver],
        locations: [upper, lower, { id: 'loc-unnamed', name: '' }],
        sections: [
          { id: 'sec-gold', name: 'Gold row', location: upper, tier: gold, count: 13 },
          { id: 'sec-silver', name: 'Silver aisle', location: upper, tier: silver, count: 6 },
          { id: 'sec-bronze', name: 'Bronze corner', location: lower, tier: silver, count: 4 },
        ],
      },
    },
  });
  if (!created.ok())
    throw new Error(`Market creation failed: ${created.status()} ${await created.text()}`);
  const { market_id: marketId } = (await created.json()) as { market_id: string };

  const layout =
    options.layout || options.metresAcross
      ? await startLayout(request, baseURL, marketId, {
          id: `fp-${marketId}`,
          locationId: upper.id,
          metresAcross: options.metresAcross,
          tables: options.tables,
          zones: options.zones,
        })
      : null;
  return { marketId, marketName, upper, lower, layout };
}

export async function seedSettledLayout(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  phase: 'applications' | 'archived' = 'applications',
): Promise<SeededLayout> {
  const seeded = await seedLayout(request, baseURL, email, password, {
    metresAcross: 30,
    tables: UPPER_HALL_SECTIONED_TABLES,
    zones: UPPER_HALL_ZONES,
    intakeMode: 'form',
  });
  await saveApplicationForm(request, baseURL, seeded.marketId, MINIMAL_APPLICATION_FORM);
  await decideReviewSetup(request, baseURL, seeded.marketId);
  for (const toPhase of phase === 'archived' ? ['applications', 'archived'] : ['applications']) {
    const moved = await request.post(`${baseURL}/markets/${seeded.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase },
    });
    if (!moved.ok())
      throw new Error(`Transition to ${toPhase} failed: ${moved.status()} ${await moved.text()}`);
  }
  return seeded;
}

export async function startLayout(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
  options: {
    locationId: string;
    id?: string;
    metresAcross?: number;
    tables?: { section: string | null; at: [number, number]; rotation?: number }[];
    zones?: SeedZone[];
    tablePrefix?: string;
    image?: string;
  },
): Promise<{ id: string; revision: number }> {
  if ((options.tables?.length || options.zones?.length) && !options.metresAcross)
    throw new Error('startLayout places tables and zones only on a calibrated layout');
  const uploaded = await request.post(`${baseURL}/floorplans/upload`, {
    multipart: {
      market_id: marketId,
      file: {
        name: 'hall.png',
        mimeType: 'image/png',
        buffer: readFileSync(options.image ?? LAYOUT_FLOORPLAN_PATH),
      },
    },
  });
  if (!uploaded.ok())
    throw new Error(`Upload failed: ${uploaded.status()} ${await uploaded.text()}`);
  const image = (await uploaded.json()) as { gridfs_id: string; width: number; height: number };
  const floorplan = {
    id: options.id ?? `fp-${options.locationId}-${marketId}`,
    locationId: options.locationId,
    revision: 0,
    imageGridfsId: image.gridfs_id,
    imageWidth: image.width,
    imageHeight: image.height,
    tables: [],
    zones: [],
    sectionStyles: [],
    startingCounts: [],
    ...(options.metresAcross
      ? {
          scalePxPerUnit: image.width / (options.metresAcross * 1000),
          referenceLineStart: [0, image.height / 2],
          referenceLineEnd: [image.width, image.height / 2],
          referenceLineLengthMm: options.metresAcross * 1000,
        }
      : {}),
  };
  const saved = await request.post(`${baseURL}/floorplans/save-to-market`, {
    data: { market_id: marketId, floorplan, revision: 0 },
  });
  if (!saved.ok()) throw new Error(`Layout save failed: ${saved.status()} ${await saved.text()}`);
  let answer = (await saved.json()) as { floorplan: { id: string; revision: number } };

  if (options.tables?.length || options.zones?.length) {
    const read = await request.get(`${baseURL}/markets/${marketId}`);
    if (!read.ok()) throw new Error(`Market read failed: ${read.status()} ${await read.text()}`);
    const { market } = (await read.json()) as {
      market: { setupObject: { tableTypes?: { id: string }[] } };
    };
    const typeId = market.setupObject.tableTypes?.[0]?.id;
    if (!typeId) throw new Error("The layout's start gave the market no table type");
    const numbers = new Map<string, number>();
    const tables = (options.tables ?? []).map((table, i) => {
      const number = table.section ? (numbers.get(table.section) ?? 0) + 1 : null;
      if (table.section && number) numbers.set(table.section, number);
      return {
        id: `${options.tablePrefix ?? 'table'}-${i + 1}`,
        sectionId: table.section,
        number,
        tableTypeId: typeId,
        xMm: table.at[0],
        yMm: table.at[1],
        rotation: table.rotation ?? 0,
      };
    });
    const zones = (options.zones ?? []).map((zone, i) => ({
      id: `zone-${i + 1}`,
      label: zone.label,
      xMm: zone.box[0],
      yMm: zone.box[1],
      widthMm: zone.box[2],
      depthMm: zone.box[3],
      rotation: zone.rotation ?? 0,
    }));
    const placed = await request.post(`${baseURL}/floorplans/save-to-market`, {
      data: {
        market_id: marketId,
        floorplan: { ...answer.floorplan, tables, zones },
        revision: answer.floorplan.revision,
      },
    });
    if (!placed.ok())
      throw new Error(`Layout save failed: ${placed.status()} ${await placed.text()}`);
    answer = (await placed.json()) as typeof answer;
  }
  return { id: answer.floorplan.id, revision: answer.floorplan.revision };
}
