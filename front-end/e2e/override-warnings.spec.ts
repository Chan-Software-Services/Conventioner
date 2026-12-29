import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { TablesPage } from './pages/TablesPage';
import { SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';
import { mongoEval } from './helpers/mongo';

const D1 = SEED_MARKET_DATE;
const D2 = '2099-05-08';
const GOLD = { id: 1, name: 'Gold' };
const SILVER = { id: 2, name: 'Silver' };

async function call(
  request: APIRequestContext,
  method: 'put' | 'delete',
  path: string,
  data: object,
) {
  return request[method](`${BACKEND_URL}${path}`, { data });
}

test('placing and swapping warn about every answer they override, and never block', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  mongoEval(
    `db.applications.updateOne({ market_id: ${JSON.stringify(marketId)}, applicant_email: 'bob@example.com' },
      { $set: { 'form_data.essential_tier_preference': { ${JSON.stringify(D1)}: ['Silver'] },
                'form_data.essential_table_choice': 'half' } })`,
  );
  seedApprovedVendor(marketId, 'carol@example.com', {
    dates: [D1, D2],
    tiers: ['Gold'],
    maxDates: 1,
  });
  seedApprovedVendor(marketId, 'dana@example.com', {
    dates: [D1],
    tiers: ['Silver'],
    tableChoice: 'either',
  });
  mongoEval(
    `db.applications.updateMany({ market_id: ${JSON.stringify(marketId)} },
      { $set: { 'form_data.essential_section_ranking': ['Hall A', 'Hall B'] } })`,
  );
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: D1 }, { date: D2 }],
    tiers: [GOLD, SILVER],
    locations: [{ name: 'Main Hall' }],
    sections: [
      { name: 'Hall A', location: { name: 'Main Hall' }, tier: GOLD, count: 2 },
      { name: 'Hall B', location: { name: 'Main Hall' }, tier: SILVER, count: 2 },
    ],
    assignmentOptions: { maxAssignmentsPerVendor: 1, maxHalfTableProportionPerSection: 50 },
  });
  for (const toPhase of ['applications', 'assignment']) {
    const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
      data: { toPhase },
    });
    expect(res.ok(), `to ${toPhase}: ${await res.text()}`).toBeTruthy();
  }
  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok(), await run.text()).toBeTruthy();

  for (const email of ['alice', 'bob', 'carol', 'dana'].map((name) => `${name}@example.com`)) {
    for (const date of [D1, D2]) {
      await call(request, 'delete', `/markets/${marketId}/placements`, { email, date });
    }
  }
  for (const [email, date, table_code, table_choice] of [
    ['alice@example.com', D1, 'Hall A 1', 'Full Table'],
    ['bob@example.com', D1, 'Hall B 1', 'Half Table (Left)'],
    ['carol@example.com', D2, 'Hall A 1', 'Full Table'],
  ]) {
    const res = await call(request, 'put', `/markets/${marketId}/placements`, {
      email,
      date,
      table_code,
      table_choice,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  const tables = new TablesPage(page);
  await tables.goto(marketId);
  await tables.setFilter('date', D1);

  await tables.vacantSeat('Hall B 2').click();
  await tables.openPicker('vendor');
  await expect(tables.pickerOptions('vendor', 'placement-dialog-fits')).toHaveText([
    /Dana Example/,
  ]);
  await expect(tables.pickerOptions('vendor', 'placement-dialog-overrides')).toHaveText([
    /Carol Example/,
  ]);

  await tables.pick('vendor', 'dana@example.com');
  await expect(tables.dialogWarning).toHaveCount(0);

  await tables.pick('vendor', 'carol@example.com');
  await expect(tables.dialogWarning).toContainText(
    'They did not accept the Silver tier on this date, which sets their price.',
  );
  await expect(tables.dialogWarning).toContainText(
    'This gives them 2 dates; they asked for at most 1.',
  );
  await expect(tables.dialogWarning).toContainText(
    'This gives them 2 dates; the market allows at most 1 per vendor.',
  );
  await tables.dialog.getByTestId('placement-dialog-confirm').click();
  await expect(tables.dialog).toBeHidden();
  await expect(tables.occupiedSeat('Hall B 2')).toHaveAttribute(
    'data-vendor-email',
    'carol@example.com',
  );

  await tables.change(tables.occupiedSeat('Hall A 1'));
  await tables.pick('swap-target', 'bob@example.com');
  const swapping = tables.dialog.getByTestId('placement-dialog-swap-warning');
  const forAlice = swapping.locator('[data-vendor-email="alice@example.com"]');
  await expect(forAlice).toContainText('Alice Example');
  await expect(forAlice).toContainText('They did not accept the Silver tier on this date');
  await expect(forAlice).toContainText(
    'They asked for a whole table. This gives them half of one.',
  );
  const forBob = swapping.locator('[data-vendor-email="bob@example.com"]');
  await expect(forBob).toContainText('Bob Example');
  await expect(forBob).toContainText('They did not accept the Gold tier on this date');
  await expect(forBob).toContainText('They asked to share a table. This gives them a whole one.');
  await expect(swapping).not.toContainText('dates');

  await tables.dialog.getByTestId('placement-dialog-swap').click();
  await expect(tables.dialog).toBeHidden();
  await expect(tables.occupiedSeat('Hall A 1')).toHaveAttribute(
    'data-vendor-email',
    'bob@example.com',
  );
  await expect(tables.occupiedSeat('Hall B 1')).toHaveAttribute(
    'data-vendor-email',
    'alice@example.com',
  );
});
