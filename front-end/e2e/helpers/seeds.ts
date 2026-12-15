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

/**
 * The market day every seeded vendor says they can attend.
 *
 * Shared on purpose: a vendor is only placeable on a date they answered for, so a setupObject
 * whose market date differs from this silently assigns nobody, and the failure reads as "the
 * solver is broken" rather than "the seed disagrees with itself".
 */
// Still to come: a market leaves draft only with dates that have not passed (E31/F01/S01). A Friday,
// as the date it replaced was.
export const SEED_MARKET_DATE = '2099-05-01';

/**
 * Vendors checked in on market days still to come, each record stored as the door stores it, at
 * the table the vendor holds that day, by `by`.
 *
 * The door takes no check-in for a day that has not begun anywhere (T318), and a seeded market's
 * days are in 2099, so a spec of what check-ins count (Stats) stores them here. A spec of the door
 * itself checks in through the door, on `calendarToday()`.
 */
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

/**
 * The least a market needs to leave draft (E31/F01/S01): a date still to come, a location, and a
 * tier with tables. For a seed whose subject is not the plan; the market asks the essential
 * questions this offering implies, as any market that opens does.
 */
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

/**
 * Result returned by seedMarketWithVendors().
 */
export interface SeedResult {
  marketId: string;
  userId: string;
  marketName: string;
  orgId: string;
}

/**
 * Result returned by seedPublishedMarketWithAssignments().
 */
export interface PublishedSeedResult extends SeedResult {
  marketSlug: string;
}

/**
 * Publish a market's results, as its owner, in Assignment with a current run stored. Every market
 * publishes them before it may enter `market_days`, on either path (E36/F04/S02, ADR 0022), and
 * after it the run is refused, so a spec publishes only once it has the run it wants.
 */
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

/**
 * Allocate tables, as Allocate tables does, and then free every seat the run gave, so a spec seats
 * its vendors by hand on an allocation: tables assigned by hand alone are no allocation, and
 * Publish results refuses them (T316). The run stays a run with nobody seated; each seat a spec
 * then gives by hand is an edit of it, as an organizer's would be.
 *
 * Each free also removes the seat from what its vendor owes, as an organizer ticking "Also remove
 * its $… from what they owe" would: a freed seat's line otherwise stays owed (Q26), and the spec's
 * money is what it seats by hand. A day seated again by hand forgets its freed line anyway.
 */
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

/** Replicates the front end's `marketNameToKebabSlug`: a market's URL-safe slug. */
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

/**
 * Log in via the API so the request context carries a Flask session cookie.
 * Returns the user UUID.
 */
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

/**
 * Helper: ensure the test user has at least one organization.
 * Assumes the request context already carries a Flask session cookie
 * (the /organizations endpoints are login-protected).
 * Creates an organization named 'E2E Test Org' if none exist, under the stack's lock and after
 * reading again inside it, so two workers that both find none make one (`stackLock.ts`).
 * Returns the organization ID.
 */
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
    // Only an approved organization creates a market (T832): the site admin's own is approved as
    // it is made, an organization of anyone else's is not.
    await approveOrganization(createBody.organization_id);
    return createBody.organization_id;
  });
}

/**
 * Take `email` off the organization, as its owner, whose session the request carries: the undo of
 * `ensureOrganizationAdmin` or `placeInOrganization` (`grantMarketRole.ts`), and nothing when they
 * are not on it.
 *
 * A spec that grants on the seed's shared organization undoes it in a teardown, `afterEach` or
 * `afterAll`, which runs however the test ends: the shards are dealt by time, so any spec may come
 * after it on the same database, and one that counts the organization's people (Manage market lists
 * them) would read a person more than the seed made.
 */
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

/**
 * Log in and make sure the user belongs to at least `count` organizations, creating the rest.
 *
 * For a spec whose subject needs a CHOICE of organization: with one, the create-market dialog
 * picks it for you. Such a spec passed only when an earlier one happened to have created more,
 * which split runs (CI shards) stopped guaranteeing. The list is read and the rest created under
 * the stack's lock for the user's organizations, so two workers that both find too few make the
 * rest once (`stackLock.ts`).
 */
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

/**
 * Helper: log in and ensure the test user has at least one organization.
 * Use this from call sites whose request context has never authenticated.
 * Returns the organization ID.
 */
export async function ensureTestOrg(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
): Promise<string> {
  await loginViaApi(request, baseURL, email, password);
  return ensureTestOrgAuthenticated(request, baseURL);
}

/**
 * Minimal application form with a single "business_name" text field.
 * Used by seeds so the form-fields guard is satisfied before opening applications.
 */
const MINIMAL_APPLICATION_FORM = {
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

/**
 * Create a test market with vendor data via the back-end API, through the
 * application-based path (no CSV upload through the UI overlay).
 *
 * The market is created in draft phase with a finalized application form and
 * source data uploaded so the assignment engine can compute assignments.
 *
 * The market stays in draft - callers that need applications or archived
 * must transition themselves. This keeps seedAssignedMarket callers compatible.
 *
 * The D9 lock ordering is enforced: the application form is finalized BEFORE
 * any Application document could be created, though none are created here.
 *
 * @param request   Playwright APIRequestContext
 * @param baseURL   Backend URL
 * @param email     Test user email
 * @param password  Test user password
 */
export async function seedMarketWithVendors(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  /**
   * A name of the caller's choosing. A market can only be renamed while it is a draft
   * (E21/F03/S04), so a spec that needs a particular name for a market further along gives it here.
   * `dates` are the market's dates, every vendor available on each; one, `SEED_MARKET_DATE`, unless
   * named. `intakeMode` is how vendors reach it; absent, a CSV market, as the server reads it.
   */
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
      // Complete, so the market may leave draft (E31/F01/S01).
      setupObject: completePlan(firstDate, moreDates),
      ...(options.intakeMode ? { intakeMode: options.intakeMode } : {}),
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  // Step 2: Finalize the application form while market is still in draft.
  await saveApplicationForm(request, baseURL, marketId, MINIMAL_APPLICATION_FORM);
  // And its review setup decided (T206): Review waits on it.
  await decideReviewSetup(request, baseURL, marketId);

  // Step 3: Seed the vendors the assignment engine will place. They are approved applications,
  // which is what a vendor is; this used to be a fabricated CSV upload because the solver read a
  // separate source_data collection.
  for (const applicant of ['alice@example.com', 'bob@example.com']) {
    seedApprovedVendor(marketId, applicant, { dates: [firstDate, ...moreDates], tiers: ['Gold'] });
  }

  return { marketId, userId, marketName, orgId };
}

/**
 * Create a published market with vendor data and a configured setupObject
 * so that the assignment algorithm can compute assignments on-the-fly.
 *
 * Unlike seedMarketWithVendors(), this also configures the market's
 * setupObject (dates, sections, tiers, locations) and publishes the market by
 * walking it through the transition endpoint to `market_days`, the phase its vendors check in on
 * their vendor page, so check-in and the vendor and table views work.
 *
 * Vendors are seeded as approved applications, which is what the solver reads. They used to be
 * a fabricated CSV upload, back when the solver read a separate source_data collection.
 *
 * @returns PublishedSeedResult with marketSlug for navigating to
 *          the market's vendor page.
 */
export async function seedPublishedMarketWithAssignments(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  // The one market date, still to come unless a spec names another.
  // `marketDates`, every date in order, in place of `marketDate` when the market runs more than
  // one day: each vendor applies for every one and is placed on each.
  // `intakeMode` as the market is created; absent, it is a CSV market, as it always was here.
  // `vendors`, the approved vendors, each given a table: alice and bob unless a spec needs more,
  // a door long enough to scroll, say.
  // `namePrefix`, the start of the market's name and so of its public addresses: a long one gives
  // the rail long addresses to lay out.
  // `sectionName`, the one section's name, which begins each table's code: "A" unless a spec needs
  // a long code, a chip that must hold one, say.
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

  // Step 2: Finalize the application form while market is still in draft.
  await saveApplicationForm(request, baseURL, marketId, MINIMAL_APPLICATION_FORM);
  // And its review setup decided (T206): Review waits on it.
  await decideReviewSetup(request, baseURL, marketId);

  // Step 3: Seed the vendors as approved applications - what a vendor is. This used to upload a
  // fabricated CSV, because the solver read a separate source_data collection.
  insertApplications(
    vendors.map((applicant) =>
      approvedVendorApplication(marketId, applicant, { dates: marketDates, tiers: ['Gold'] }),
    ),
  );

  // Step 4: Put the setupObject directly. A market date is now just a date: it carried a
  // spreadsheet column name only so the solver could look the answer up by heading.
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

  // Step 4: Publish, by walking the edges a real organizer walks, running the assignment from the
  // phase that runs it. `market_days` means "this market is running" and is the only phase a
  // vendor checks in in; its entry invariant is that an assignment exists, because a market with
  // no placements would serve a vendor page that can tell nobody where to stand.
  //
  // The assignment used to be run first, from `draft`. Assign is an operation of the `assignment`
  // phase and refuses everywhere else (E10/F03/S02), so the seed now walks the journey rather
  // than taking a shortcut through it.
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

  // A market tells its vendors before it goes live (E36/F04/S02), on either path (ADR 0022).
  await publishResults(request, baseURL, email, marketId);

  await transitionTo('market_days');

  return { marketId, userId, marketName, orgId, marketSlug };
}

/** The floor plan the layout specs upload: an 800 x 600 px hall, fixture data. */
export const LAYOUT_FLOORPLAN_PATH = fileURLToPath(
  new URL('../fixtures/test-floorplan.png', import.meta.url),
);

/** A second floor plan, of other bytes and pixels (960 x 720 px, the first's 4:3 hall), for a
 *  market whose two locations' images must be told apart (T501); fixture data. */
export const SECOND_FLOORPLAN_PATH = fileURLToPath(
  new URL('../fixtures/test-floorplan-second.png', import.meta.url),
);

/** The two halls `seedLayout` gives its market, and their sections. */
export const UPPER_HALL = { id: 'loc-upper-hall', name: 'Upper Hall' };
export const LOWER_HALL = { id: 'loc-lower-hall', name: 'Lower Hall' };

export interface SeededLayout {
  marketId: string;
  marketName: string;
  upper: typeof UPPER_HALL;
  lower: typeof LOWER_HALL;
  /** Upper Hall's layout, when it was asked for: its id and the revision stored. */
  layout: { id: string; revision: number } | null;
}

/** A table `seedLayout` places: its section (null for none), its centre in millimetres and its
 *  turn. Numbers run 1 to N in each section, in the order given. */
export interface SeedTable {
  section: 'sec-gold' | 'sec-silver' | null;
  at: [number, number];
  rotation?: number;
}

export interface SeedZone {
  label: string;
  /** Its top-left corner, its width and its depth, in millimetres. */
  box: [number, number, number, number];
  /** Its turn in degrees clockwise about its centre; none unless given. */
  rotation?: number;
}

/** A row of `count` six-foot tables, touching, from its first table's centre: across the hall, or
 *  down it with each table turned a quarter. */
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

/**
 * Upper Hall laid out, in a hall 30 m by 22.5 m: Gold row's 13 tables, 9 down the west wall and 4
 * along the top; Silver aisle's 6 across the middle; one table in no section, turned 30°; a stage
 * and a pillar as no-table zones.
 */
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
/** Upper Hall's tables but the one in no section, which a market leaving Draft may not have. */
export const UPPER_HALL_SECTIONED_TABLES = UPPER_HALL_TABLES.filter((table) => table.section);

/** A table of a layout, as the server stores it. */
export interface StoredLayoutTable {
  id: string;
  sectionId: string | null;
  number: number | null;
  tableTypeId: string;
  xMm: number;
  yMm: number;
  rotation: number;
}

/** The tables of a market's first layout (`seedLayout`'s Upper Hall), as the server holds them. */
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

/**
 * A draft market with two locations laid out for (T257): Upper Hall with Gold row (13 tables) and
 * Silver aisle (6), Lower Hall with Bronze corner (4), and a third location with no name, which
 * offers no layout. Upper Hall's layout is started when asked (`startLayout`), calibrated to
 * `metresAcross` when given, with `tables` and `zones` on it. `intakeMode` is how vendors reach it;
 * absent, a CSV market, as the server reads it.
 */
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
    /** The market's one date, `SEED_MARKET_DATE` unless given. */
    marketDate?: string;
  } = {},
): Promise<SeededLayout> {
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
        locations: [UPPER_HALL, LOWER_HALL, { id: 'loc-unnamed', name: '' }],
        sections: [
          { id: 'sec-gold', name: 'Gold row', location: UPPER_HALL, tier: gold, count: 13 },
          { id: 'sec-silver', name: 'Silver aisle', location: UPPER_HALL, tier: silver, count: 6 },
          { id: 'sec-bronze', name: 'Bronze corner', location: LOWER_HALL, tier: silver, count: 4 },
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
          locationId: UPPER_HALL.id,
          metresAcross: options.metresAcross,
          tables: options.tables,
          zones: options.zones,
        })
      : null;
  return { marketId, marketName, upper: UPPER_HALL, lower: LOWER_HALL, layout };
}

/**
 * A layout past Draft (T257): `seedLayout`'s market, taking applications on its own page, Upper
 * Hall laid out in Draft with every table in a section (`UPPER_HALL_SECTIONED_TABLES`) and its
 * zones, then moved on by its owner to Applications, and to Archived when asked.
 */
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

/**
 * Start a location's layout on a market in Draft, as the layout page does (T257): its floorplan,
 * the PNG at `image` (`fixtures/test-floorplan.png` unless given), uploaded and saved, and
 * calibrated to `metresAcross` when given. On a calibrated layout `tables` and `zones` are placed
 * by a second save, each table of the market's first table type, the "Standard 6 ft" the layout's
 * start gave a market with none, its section named by id and numbered 1 to N in each section in the
 * order given. The layout as stored: its id and its revision.
 */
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
    /** What each table's id starts with, `table` unless given: a market of two layouts gives each
     *  its own, since a seat names its table by id alone. */
    tablePrefix?: string;
    /** The floorplan's PNG, by path: `LAYOUT_FLOORPLAN_PATH` unless given. */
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
