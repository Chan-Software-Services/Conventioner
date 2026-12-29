import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { savePlan } from './helpers/savePlan';
import { mongoEval } from './helpers/mongo';
import { TablesPage } from './pages/TablesPage';

const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const GOLD = { id: 1, name: 'Gold' };
const SILVER = { id: 2, name: 'Silver' };

const PLAN = {
  priority: [],
  marketDates: [{ date: SEED_MARKET_DATE }],
  tiers: [GOLD, SILVER],
  locations: [{ name: 'Main Hall' }],
  sections: [
    { name: 'North Wing', location: { name: 'Main Hall' }, tier: GOLD, count: 2 },
    { name: 'Landing', location: { name: 'Main Hall' }, tier: SILVER, count: 2 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: 1, maxHalfTableProportionPerSection: 50 },
  pricing: {
    currency: 'CAD',
    halfTablePercent: 50,
    everyoneElse: [
      { tier: 'Gold', cents: 3500 },
      { tier: 'Silver', cents: 3000 },
    ],
  },
};

async function put(request: APIRequestContext, path: string, data: Record<string, unknown>) {
  const res = await request.put(`${BACKEND_URL}${path}`, { data });
  expect(res.ok(), `put ${path}: ${await res.text()}`).toBeTruthy();
}

async function aliceAtNorthWing1(request: APIRequestContext): Promise<string> {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  mongoEval(
    `db.applications.updateMany({ market_id: ${JSON.stringify(marketId)} },
      { $set: { 'form_data.essential_section_ranking': ['North Wing', 'Landing'] } })`,
  );
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, PLAN);
  for (const toPhase of ['applications', 'assignment']) {
    const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
      data: { toPhase },
    });
    expect(res.ok(), `transition to ${toPhase}: ${await res.text()}`).toBeTruthy();
  }
  await put(request, `/markets/${marketId}/placements`, {
    email: ALICE,
    date: SEED_MARKET_DATE,
    tableCode: 'North Wing 1',
    tableChoice: 'Full Table',
  });
  return marketId;
}

interface HistoryEntry {
  id: string;
  action: string;
  kind: string;
  vendors: string[];
  detail: { table_code?: string; before?: { table_code: string } | null } | null;
}

async function history(page: Page, marketId: string): Promise<HistoryEntry[]> {
  const res = await page.request.get(`${APP_API}/markets/${marketId}/history`);
  expect(res.ok(), `history: ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { entries: HistoryEntry[] }).entries;
}

async function aliceOwes(page: Page, marketId: string) {
  const res = await page.request.get(`${APP_API}/markets/${marketId}/payments/${ALICE}`);
  expect(res.ok(), `account: ${await res.text()}`).toBeTruthy();
  const account = (await res.json()) as {
    lines: { date: string; tableCode: string; owedCents: number | null }[];
  };
  return account.lines.find((line) => line.date === SEED_MARKET_DATE);
}

async function openAlicesSeat(page: Page, marketId: string): Promise<TablesPage> {
  const tables = new TablesPage(page);
  await tables.goto(marketId);
  const seat = tables.seatIn('North Wing 1', ALICE);
  await expect(seat).toBeVisible({ timeout: 15000 });
  await tables.change(seat);
  await expect(tables.dialog).toBeVisible();
  return tables;
}

test('a vendor moves from their seat to an empty Silver table in one change', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await aliceAtNorthWing1(request);
  expect(await aliceOwes(page, marketId)).toMatchObject({
    tableCode: 'North Wing 1',
    owedCents: 3500,
  });
  const before = new Set((await history(page, marketId)).map((entry) => entry.id));

  const tables = await openAlicesSeat(page, marketId);
  await expect(tables.action('move')).toBeChecked();
  await tables.openPicker('move-target');
  await expect(tables.pickerOptions('move-target')).toHaveCount(3);
  expect(await tables.moveOptionCodes()).toEqual(['North Wing 2', 'Landing 1', 'Landing 2']);

  await tables.moveTo('Landing 2');
  await expect(tables.dialog).toBeHidden();

  await expect(tables.seatIn('Landing 2', ALICE)).toBeVisible();
  await expect(tables.vacantSeat('North Wing 1')).toBeVisible();
  await expect(tables.seatOf(ALICE)).toHaveCount(1);

  const added = (await history(page, marketId)).filter((entry) => !before.has(entry.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ action: 'assign', kind: 'placed', vendors: [ALICE] });
  expect(added[0]!.detail).toMatchObject({
    table_code: 'Landing 2',
    before: { table_code: 'North Wing 1' },
  });

  expect(await aliceOwes(page, marketId)).toMatchObject({
    tableCode: 'Landing 2',
    owedCents: 3000,
  });
});

test('a move to a seat taken meanwhile is refused in the dialog, which stays open', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await aliceAtNorthWing1(request);
  const tables = await openAlicesSeat(page, marketId);
  await tables.pickerField('move-target').fill('Landing 1');
  await tables.moveOption('Landing 1').click();

  await put(request, `/markets/${marketId}/placements`, {
    email: BOB,
    date: SEED_MARKET_DATE,
    tableCode: 'Landing 1',
    tableChoice: 'Full Table',
  });

  await tables.moveButton.click();
  await expect(tables.dialogError).toHaveText(
    `${BOB} already holds Landing 1 (Full Table) on May 1, 2099. Choose another seat, or swap the two vendors.`,
  );
  await expect(tables.dialog).toBeVisible();

  await expect(tables.seatIn('Landing 1', BOB)).toBeVisible();
  await expect(tables.seatIn('North Wing 1', ALICE)).toBeVisible();
  await expect(tables.pickerField('move-target')).toHaveValue('');
  await expect(tables.moveButton).toBeDisabled();
  await tables.openPicker('move-target');
  await expect(tables.pickerOptions('move-target')).toHaveCount(2);
  expect(await tables.moveOptionCodes()).toEqual(['North Wing 2', 'Landing 2']);
  await expect(tables.dialogError).toBeVisible();

  await tables.moveTo('Landing 2');
  await expect(tables.dialog).toBeHidden();
  await expect(tables.seatIn('Landing 2', ALICE)).toBeVisible();
  await expect(tables.seatIn('Landing 1', BOB)).toBeVisible();
});

test('an empty seat takes a vendor seated elsewhere that day, moving them in one change', async ({
  authenticatedPage: page,
  request,
}) => {
  const marketId = await aliceAtNorthWing1(request);
  const before = new Set((await history(page, marketId)).map((entry) => entry.id));

  const tables = new TablesPage(page);
  await tables.goto(marketId);
  await expect(tables.seatIn('North Wing 1', ALICE)).toBeVisible({ timeout: 15000 });
  await tables.vacantSeat('Landing 1').click();
  await expect(tables.dialog).toBeVisible();

  await tables.openPicker('vendor');
  await expect(tables.seatedElsewhere).toContainText('Seated elsewhere today (moves them)');
  const alice = tables.pickerOptions('vendor', 'placement-dialog-seated-elsewhere');
  await expect(alice).toHaveCount(1);
  await expect(alice).toContainText(`(${ALICE})`);
  await expect(alice).toContainText('Leaves North Wing 1, a whole table');
  await expect(tables.placeButton).toHaveText('Assign them here');

  await tables.pick('vendor', ALICE, 'North Wing 1');
  await expect(tables.placeButton).toHaveText('Move them here');
  await tables.placeButton.click();
  await expect(tables.dialog).toBeHidden();

  await expect(tables.seatIn('Landing 1', ALICE)).toBeVisible();
  await expect(tables.vacantSeat('North Wing 1')).toBeVisible();
  await expect(tables.seatOf(ALICE)).toHaveCount(1);

  const added = (await history(page, marketId)).filter((entry) => !before.has(entry.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ action: 'assign', kind: 'placed', vendors: [ALICE] });
  expect(added[0]!.detail).toMatchObject({
    table_code: 'Landing 1',
    before: { table_code: 'North Wing 1' },
  });
  expect(await aliceOwes(page, marketId)).toMatchObject({
    tableCode: 'Landing 1',
    owedCents: 3000,
  });
});
