import { test, expect } from './fixtures';
import { savePlan } from './helpers/savePlan';
import { APP_API, TEST_USER } from './fixtures';
import { SEED_MARKET_DATE, ensureTestOrg, loginViaApi } from './helpers/seeds';
import { seedApprovedVendor } from './helpers/seedApplication';

const GARDEN = 'Garden';
const HALL = 'Main Hall';

test.describe('Section preference', () => {
  test('a vendor is placed in the section they ranked first', async ({
    authenticatedPage: page,
  }) => {
    const ctx = page.request;
    await loginViaApi(ctx, APP_API, TEST_USER.email, TEST_USER.password);
    const orgId = await ensureTestOrg(ctx, APP_API, TEST_USER.email, TEST_USER.password);

    const marketName = `Section Preference ${Date.now()}`;
    const createRes = await ctx.post(`${APP_API}/markets`, {
      headers: { 'Content-Type': 'application/json' },
      data: {
        name: marketName,
        creationDate: new Date().toISOString(),
        organizationId: orgId,
      },
    });
    expect(createRes.ok(), await createRes.text()).toBeTruthy();
    const { market_id: marketId } = (await createRes.json()) as { market_id: string };

    const tier = { id: 1, name: 'Gold' };
    const setupObject = {
      priority: [],
      marketDates: [{ date: SEED_MARKET_DATE }],
      tiers: [tier],
      locations: [{ name: HALL }, { name: GARDEN }],
      sections: [
        { name: HALL, location: { name: HALL }, tier, count: 2 },
        { name: GARDEN, location: { name: GARDEN }, tier, count: 2 },
      ],
      assignmentOptions: { maxAssignmentsPerVendor: 1, maxHalfTableProportionPerSection: 100 },
      floorplans: null,
    };

    seedApprovedVendor(marketId, 'prefers-garden@example.com', {
      dates: [SEED_MARKET_DATE],
      tiers: [tier.name],
      sections: [GARDEN, HALL],
    });
    seedApprovedVendor(marketId, 'prefers-hall@example.com', {
      dates: [SEED_MARKET_DATE],
      tiers: [tier.name],
      sections: [HALL, GARDEN],
    });

    await savePlan(ctx, APP_API, TEST_USER.email, marketId, setupObject);

    const assignmentRes = await ctx.get(`${APP_API}/markets/${marketId}/assignment`);
    expect(assignmentRes.ok(), await assignmentRes.text()).toBeTruthy();
    const assigned = (await assignmentRes.json()) as Record<string, unknown>;

    const placements = ((assigned.assignmentObject as Record<string, unknown>)?.vendorAssignments ??
      []) as Array<{ email: string; section: string }>;
    const sectionFor = (email: string) => placements.find((p) => p.email === email)?.section;

    expect(sectionFor('prefers-garden@example.com')).toBe(GARDEN);
    expect(sectionFor('prefers-hall@example.com')).toBe(HALL);
  });
});
