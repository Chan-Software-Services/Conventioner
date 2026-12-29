import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  ensureTestOrg,
  loginViaApi,
  seedLayout,
  seedMarketWithVendors,
  seedSettledLayout,
  UPPER_HALL_TABLES,
} from './helpers/seeds';
import { savePlan } from './helpers/savePlan';
import { marketSetupPath } from './helpers/marketScreens';
import type { Page } from '@playwright/test';

const CARDS = ['dates', 'tiers', 'locations', 'sections', 'pricing', 'intake', 'form'] as const;
type Card = (typeof CARDS)[number];

const CARD_GRID_ONE_TRACK_PX = 900;
const CARD_GRID_GAP_PX = 32;
const HALF_CARD_LEAST_PX = (CARD_GRID_ONE_TRACK_PX - CARD_GRID_GAP_PX) / 2;

const TIERS = [
  { id: 1, name: 'Premium' },
  { id: 2, name: 'Standard' },
  { id: 3, name: 'Community' },
];
const LOCATIONS = [
  'Main Hall',
  'East Wing',
  'West Wing',
  'Courtyard',
  'Mezzanine',
  'Loading Bay',
  'Garden Terrace',
  'Foyer',
  'Rooftop',
].map((name) => ({ name }));

const PLAN = {
  priority: [],
  marketDates: [{ date: '2026-10-03' }, { date: '2026-10-10' }],
  tiers: TIERS,
  locations: LOCATIONS,
  sections: [
    { name: 'Front Row', location: { name: 'Main Hall' }, tier: TIERS[0], count: 12 },
    { name: 'Courtyard Stalls', location: { name: 'Courtyard' }, tier: TIERS[2], count: 20 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
};

async function boxes(page: Page) {
  return page.evaluate(
    (cards) => {
      const out: Record<
        string,
        { x: number; y: number; w: number; h: number; inset: number | null }
      > = {};
      for (const card of cards) {
        const el = document.querySelector(`[data-testid="plan-card-${card}"]`) as HTMLElement;
        const box = el.getBoundingClientRect();
        const row = el.querySelector('.rows > *') as HTMLElement | null;
        out[card] = {
          x: Math.round(box.left),
          y: Math.round(box.top),
          w: Math.round(box.width),
          h: Math.round(box.height),
          inset: row ? Math.round(row.getBoundingClientRect().left - box.left) : null,
        };
      }
      return out;
    },
    CARDS as unknown as string[],
  ) as Promise<Record<Card, { x: number; y: number; w: number; h: number; inset: number | null }>>;
}

async function truncatedSelects(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    return Array.from(
      document.querySelectorAll('[data-testid="plan-card-sections"] select'),
    ).flatMap((node) => {
      const select = node as HTMLSelectElement;
      const style = getComputedStyle(select);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const text = select.options[select.selectedIndex]?.text ?? '';
      const room =
        select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return canvas.measureText(text).width > room ? [text] : [];
    });
  });
}

async function expectTierAndLocationRowsToMatch(page: Page) {
  await expect(page.getByTestId('setup-tier-name-input-0')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('setup-location-name-input-0')).toBeVisible();

  const firstRow = async (list: 'tier' | 'location') => {
    const headings = (await page.getByTestId(`setup-${list}-headings`).boundingBox())!;
    const row = (await page.getByTestId(`setup-${list}-row-0`).boundingBox())!;
    return { height: row.height, underHeading: row.y - (headings.y + headings.height) };
  };

  expect(await firstRow('tier')).toEqual(await firstRow('location'));
}

test.describe('Plan cards share a row', () => {
  let marketId: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedMarketWithVendors(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, PLAN);
  });

  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 800 },
  ]) {
    test(`at ${size.width}px, tiers sit beside locations and intake beside the form`, async ({
      authenticatedPage: page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(marketSetupPath(marketId, 'setup'));
      await expect(page.getByTestId('plan-card-locations')).toBeVisible({ timeout: 15000 });
      const b = await boxes(page);

      expect(b.tiers.y, 'Tier and Location share a row').toBe(b.locations.y);
      expect(b.tiers.x).toBeLessThan(b.locations.x);
      expect(b.intake.y, 'How vendors apply and Application form share a row').toBe(b.form.y);
      expect(b.intake.x).toBeLessThan(b.form.x);

      const row = b.locations.x + b.locations.w - b.tiers.x;
      expect(Math.abs(b.dates.w - row)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.sections.w - row)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.pricing.w - row)).toBeLessThanOrEqual(1);
      expect(b.tiers.w).toBe(b.locations.w);

      expect(b.tiers.h).toBeLessThan(b.locations.h - 100);

      expect(new Set([b.tiers.inset, b.locations.inset, b.sections.inset]).size).toBe(1);

      expect(await truncatedSelects(page)).toEqual([]);
    });
  }

  test('a tier row is as tall as a location row and starts as far under its heading', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expectTierAndLocationRowsToMatch(page);
  });

  test("at the app's 1000px floor the plan keeps two tracks, nothing truncated", async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('plan-card-locations')).toBeVisible({ timeout: 15000 });
    const b = await boxes(page);

    expect(b.tiers.y, JSON.stringify(b)).toBe(b.locations.y);
    expect(b.intake.y).toBe(b.form.y);
    expect(b.tiers.w).toBeGreaterThanOrEqual(HALF_CARD_LEAST_PX);
    expect(await truncatedSelects(page)).toEqual([]);
  });
});

test.describe('A settled plan', () => {
  let marketId: string;

  test.beforeAll(async ({ request }) => {
    const seeded = await seedSettledLayout(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  test('keeps a tier row as tall as a location row with no remove buttons to size them', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('setup-tier-remove-0')).toBeHidden();
    await expectTierAndLocationRowsToMatch(page);
  });
});

test.describe("Section setup reads a laid-out location's counts", () => {
  let marketId: string;

  test.beforeAll(async ({ request }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: UPPER_HALL_TABLES,
    });
    marketId = seeded.marketId;
  });

  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 800 },
    { width: 1000, height: 900 },
  ]) {
    test(`at ${size.width}px, the count and its source stand in their cell, on the row's line`, async ({
      authenticatedPage: page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(marketSetupPath(marketId, 'setup'));
      const count = page.getByTestId('setup-section-count-0');
      await expect(count).toHaveText('13');
      const source = page.getByTestId('setup-section-count-source-0');
      await expect(source).toHaveText('from the layout');
      await expect(page.getByTestId('setup-section-count-1')).toHaveText('6');
      const typed = page.getByTestId('setup-section-count-input-2');
      await expect(typed).toHaveValue('4');
      await expect(page.getByTestId('setup-section-total')).toHaveText('Total tables: 23');

      const measured = await page.evaluate(() => {
        const box = (testId: string) =>
          document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const source = document.querySelector('[data-testid="setup-section-count-source-0"]')!;
        const cell = source.closest('.row-item')!.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(source);
        const words = text.getBoundingClientRect();
        const row = box('setup-section-row-0');
        const plain = box('setup-section-row-2');
        const card = box('plan-card-sections');
        return {
          lines: text.getClientRects().length,
          wordsLeft: words.left,
          wordsRight: words.right,
          cellLeft: cell.left,
          cellRight: cell.right,
          cardRight: card.right,
          rowRight: row.right,
          countLeft: box('setup-section-count-0').left,
          typedLeft: box('setup-section-count-input-2').left,
          rowHeight: row.height,
          plainHeight: plain.height,
        };
      });
      expect(measured.lines).toBe(1);
      expect(measured.wordsLeft).toBeGreaterThanOrEqual(measured.cellLeft);
      expect(measured.wordsRight).toBeLessThanOrEqual(measured.cellRight);
      expect(measured.rowRight).toBeLessThanOrEqual(measured.cardRight);
      expect(Math.abs(measured.countLeft - measured.typedLeft)).toBeLessThanOrEqual(1);
      expect(measured.rowHeight).toBeLessThanOrEqual(measured.plainHeight + 1);
      expect(await truncatedSelects(page)).toEqual([]);
    });
  }
});
