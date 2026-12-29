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

/**
 * Plan cards share a row, by one written rule (E23/F01/S01, from the-plan-uses-its-space 01).
 *
 * A screen of cards is a two-track grid: a card is half width unless it declares itself wide, a
 * card ends at its own content, below 900px of room it is one track, and every card has the same
 * inner gutter. On the plan, Market dates, Section setup and Pricing are wide; Tier setup sits
 * beside Location setup, and How vendors apply beside Application form.
 */

const CARDS = ['dates', 'tiers', 'locations', 'sections', 'pricing', 'intake', 'form'] as const;
type Card = (typeof CARDS)[number];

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

/** Three tiers beside nine locations: two cards of very different heights in one row. */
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

/** Whether any select in Section setup shows less than the whole of its chosen value. */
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
      // The room for the value: the box less its padding, which holds the chevron's room too.
      const room =
        select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return canvas.measureText(text).width > room ? [text] : [];
    });
  });
}

async function expectTierAndLocationRowsToMatch(page: Page) {
  await expect(page.getByTestId('setup-tier-name-input-0')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('setup-location-name-input-0')).toBeVisible();

  const firstRow = (card: string, input: string) =>
    page.getByTestId(card).evaluate((element, testId) => {
      const heading = element.querySelector('h3')!.parentElement!.getBoundingClientRect();
      const row = element
        .querySelector(`[data-testid="${testId}"]`)!
        .closest('.row-container')!
        .getBoundingClientRect();
      return { height: row.height, underHeading: row.top - heading.bottom };
    }, input);

  expect(await firstRow('plan-card-tiers', 'setup-tier-name-input-0')).toEqual(
    await firstRow('plan-card-locations', 'setup-location-name-input-0'),
  );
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

      // The wide cards span the row: as wide as the two halves and the gap between them. Each edge
      // is rounded on its own, so a row of odd width lands a pixel either way.
      const row = b.locations.x + b.locations.w - b.tiers.x;
      expect(Math.abs(b.dates.w - row)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.sections.w - row)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.pricing.w - row)).toBeLessThanOrEqual(1);
      expect(b.tiers.w).toBe(b.locations.w);

      // A card ends at its own content: three tiers beside nine locations do not stretch to match.
      expect(b.tiers.h).toBeLessThan(b.locations.h - 100);

      // One inner gutter: every list's rows start at the same inset from their card.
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
    // The frame's gutter and the page's own 24px leave the plan 920px of room at the floor, over
    // the 900 where the grid falls to one track: two half cards of 444, past the 434 a half
    // card is allowed. It was one track here while the plan padded itself 40px (T15).
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('plan-card-locations')).toBeVisible({ timeout: 15000 });
    const b = await boxes(page);

    expect(b.tiers.y, JSON.stringify(b)).toBe(b.locations.y);
    expect(b.intake.y).toBe(b.form.y);
    expect(b.tiers.w).toBeGreaterThanOrEqual(434);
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
    await expect(page.getByRole('button', { name: 'Remove tier 1' })).toBeHidden();
    await expectTierAndLocationRowsToMatch(page);
  });
});

/**
 * A laid-out location's counts are read from its layout (T257): "13" with "from the layout" under
 * it where the typed field stood, at each width the plan's cards are held at.
 */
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
      // Lower Hall has no layout: its count is still a field, in the same column.
      const typed = page.getByTestId('setup-section-count-input-2');
      await expect(typed).toHaveValue('4');
      // One of the layout's tables is in no section, so the sections hold 19 of its 20, and 4.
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
          // The words whole, on one line, inside their cell and their card.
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
      // The read count starts where a typed one does.
      expect(Math.abs(measured.countLeft - measured.typedLeft)).toBeLessThanOrEqual(1);
      // Two lines of words make a row no taller than a field does.
      expect(measured.rowHeight).toBeLessThanOrEqual(measured.plainHeight + 1);
      expect(await truncatedSelects(page)).toEqual([]);
    });
  }
});
