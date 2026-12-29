import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { savePlan } from './helpers/savePlan';
import { changeASettledPlan } from './helpers/settledPlanChanged';
import type { APIRequestContext } from '@playwright/test';
import { loginViaApi, ensureTestOrgAuthenticated } from './helpers/seeds';
import {
  seedPhaseMarket,
  seedApplicationWithStatus,
  transitionMarket,
  type PhaseMarketSeed,
} from './helpers/seedPhaseMarket';

const PLAN = {
  priority: [],
  marketDates: [{ date: '2099-08-01' }],
  tiers: [{ id: 1, name: 'Gold' }],
  locations: [{ name: 'Main Hall' }],
  sections: [
    { name: 'Front', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count: 3 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: 1, maxHalfTableProportionPerSection: 50 },
};

async function setPlan(
  request: APIRequestContext,
  seed: PhaseMarketSeed,
  sectionCount: number,
): Promise<void> {
  await savePlan(request, BACKEND_URL, TEST_USER.email, seed.marketId, {
    ...PLAN,
    sections: [{ ...PLAN.sections[0], count: sectionCount }],
  });
}

function place(request: APIRequestContext, marketId: string, body: Record<string, unknown>) {
  return request.put(`${BACKEND_URL}/markets/${marketId}/placements`, {
    headers: { 'Content-Type': 'application/json' },
    data: body,
  });
}

test.describe('Placement pins', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await ensureTestOrgAuthenticated(request, BACKEND_URL);
    seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await setPlan(request, seed, 3);
    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'pinned@example.com');
    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'other@example.com');
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'applications');
  });

  test.beforeEach(async ({ request }) => {
    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('a second pin to an occupied seat is refused, naming the vendor already there', async ({
    request,
  }) => {
    const first = await place(request, seed.marketId, {
      email: 'pinned@example.com',
      date: '2099-08-01',
      tableCode: 'Front 1',
      tableChoice: 'Full Table',
    });
    expect(first.ok(), await first.text()).toBeTruthy();

    const second = await place(request, seed.marketId, {
      email: 'other@example.com',
      date: '2099-08-01',
      tableCode: 'Front 1',
      tableChoice: 'Full Table',
    });

    expect(second.status()).toBe(409);
    expect(await second.text()).toContain('pinned@example.com');
  });

  test('an orphaned pin blocks the way into assignment, and clearing it unblocks', async ({
    request,
  }) => {
    const pinned = await place(request, seed.marketId, {
      email: 'pinned@example.com',
      date: '2099-08-01',
      tableCode: 'Front 3',
      tableChoice: 'Full Table',
    });
    expect(pinned.ok(), await pinned.text()).toBeTruthy();

    changeASettledPlan(seed.marketId, { ...PLAN, sections: [{ ...PLAN.sections[0], count: 1 }] });

    const blocked = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'assignment' },
    });
    expect(blocked.ok()).toBeFalsy();
    const refusal = await blocked.text();
    expect(refusal).toContain('pinned@example.com');
    expect(refusal).toContain('Front 3');

    const marketRes = await request.get(`${BACKEND_URL}/markets/${seed.marketId}`);
    const { market } = (await marketRes.json()) as {
      market: { assignmentObject?: { vendorAssignments?: Array<{ tableCode: string }> } };
    };
    expect(
      (market.assignmentObject?.vendorAssignments ?? []).map((row) => row.tableCode),
    ).toContain('Front 3');

    const rePlaced = await place(request, seed.marketId, {
      email: 'pinned@example.com',
      date: '2099-08-01',
      tableCode: 'Front 1',
      tableChoice: 'Full Table',
    });
    expect(rePlaced.ok(), await rePlaced.text()).toBeTruthy();

    const allowed = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'assignment' },
    });
    expect(allowed.ok(), await allowed.text()).toBeTruthy();
  });
});
