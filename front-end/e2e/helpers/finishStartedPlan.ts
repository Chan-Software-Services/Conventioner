import type { APIRequestContext } from '@playwright/test';
import { savePlan } from './savePlan';

export async function finishStartedPlan(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  marketId: string,
): Promise<void> {
  const res = await request.get(`${baseURL}/markets/${marketId}`);
  const { market } = (await res.json()) as {
    market: {
      setupObject: { tiers: Array<{ id: number; name: string }> } & Record<string, unknown>;
    };
  };
  const setup = market.setupObject;
  const location = { name: 'Main Hall' };
  await savePlan(request, baseURL, email, marketId, {
    ...setup,
    locations: [location],
    sections: setup.tiers.length
      ? setup.tiers.map((tier) => ({ name: `${tier.name} Hall`, location, tier, count: 200 }))
      : [{ name: 'Hall', location, tier: null, count: 200 }],
  });
}

export const UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS: Record<string, number> = {
  'days-as-one-question': 2034,
  'five-day-grid': 2031,
};
