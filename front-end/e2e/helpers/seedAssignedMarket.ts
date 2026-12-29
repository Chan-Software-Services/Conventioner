import type { APIRequestContext } from '@playwright/test';
import { savePlan } from './savePlan';
import {
  SEED_MARKET_DATE,
  startLayout,
  type SeedResult,
  seedMarketWithVendors,
  marketNameToSlug,
} from './seeds';

export interface AssignedSeedResult extends SeedResult {
  slug: string;
  assignmentObject: Record<string, unknown>;
}

export async function seedAssignedMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  options: {
    name?: string;
    run?: boolean;
    tables?: number;
    dates?: string[];
    intakeMode?: 'csv' | 'form';
    laidOut?: boolean;
  } = {},
): Promise<AssignedSeedResult> {
  const seed = await seedMarketWithVendors(request, baseURL, email, password, options);

  const setupObject = {
    priority: [],
    marketDates: (options.dates ?? [SEED_MARKET_DATE]).map((date) => ({ date })),
    tiers: [{ id: 1, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [
      {
        name: 'Hall A',
        location: { name: 'Main Hall' },
        tier: { id: 1, name: 'Gold' },
        count: options.tables ?? 5,
      },
    ],
    assignmentOptions: {
      maxAssignmentsPerVendor: options.dates?.length ?? 1,
      maxHalfTableProportionPerSection: 50,
    },
  };

  await savePlan(request, baseURL, email, seed.marketId, setupObject);
  if (options.laidOut) await layOutMainHall(request, baseURL, seed.marketId, options.tables ?? 5);

  for (const toPhase of ['applications', 'assignment']) {
    const res = await request.post(
      `${baseURL}/markets/${encodeURIComponent(seed.marketId)}/transition`,
      {
        headers: { 'Content-Type': 'application/json' },
        data: { toPhase },
      },
    );
    if (!res.ok()) {
      throw new Error(`Transition to ${toPhase} failed: ${res.status()} ${await res.text()}`);
    }
  }

  if (options.run === false) {
    return { ...seed, slug: marketNameToSlug(seed.marketName), assignmentObject: {} };
  }

  const assignRes = await request.post(
    `${baseURL}/markets/${encodeURIComponent(seed.marketId)}/assignment`,
  );
  if (!assignRes.ok()) {
    throw new Error(`Assignment run failed: ${assignRes.status()} ${await assignRes.text()}`);
  }
  const assignedMarket = (await assignRes.json()) as Record<string, unknown>;

  const storedAssignment = (assignedMarket.assignmentObject || {}) as Record<string, unknown>;

  const slug = marketNameToSlug(seed.marketName);

  return { ...seed, slug, assignmentObject: storedAssignment };
}

async function layOutMainHall(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
  count: number,
): Promise<void> {
  const read = await request.get(`${baseURL}/markets/${encodeURIComponent(marketId)}`);
  if (!read.ok()) throw new Error(`Market read failed: ${read.status()} ${await read.text()}`);
  const { market } = (await read.json()) as {
    market: { setupObject: { locations: { id: string }[]; sections: { id: string }[] } };
  };
  const [hall] = market.setupObject.locations;
  const [section] = market.setupObject.sections;
  await startLayout(request, baseURL, marketId, {
    locationId: hall.id,
    metresAcross: 30,
    tables: Array.from({ length: count }, (_, i) => ({
      section: section.id,
      at: [3000 + i * 2000, 5000] as [number, number],
    })),
  });
}
