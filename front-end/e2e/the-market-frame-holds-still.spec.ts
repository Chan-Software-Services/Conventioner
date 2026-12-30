import type { Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  vendorPagePath,
} from './helpers/marketScreens';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';

test.use({ viewport: { width: 1440, height: 900 } });

const TOO_NARROW_FOR_ONE_ROW_PX = 1000;

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not rendered');
  return b;
}

const middle = (b: { y: number; height: number }) => b.y + b.height / 2;

async function frameOn(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId('market-bar-title')).toBeVisible();
  return box(page.getByTestId('market-bar'));
}

test("the rail holds the market's two addresses, whole, and the next step on one row at 1440", async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId, marketSlug } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await page.goto(marketSetupPath(marketId, 'applications'));

  const market = page.getByTestId('phase-rail-market-page');
  const vendor = page.getByTestId('phase-rail-vendor-page');
  const next = page.getByTestId('phase-transition-assignment');
  const row = middle(await box(market));
  expect(Math.abs(middle(await box(vendor)) - row)).toBeLessThan(4);
  expect(Math.abs(middle(await box(next)) - row)).toBeLessThan(4);

  for (const [chip, end] of [
    [market, marketPagePath(marketSlug)],
    [vendor, vendorPagePath(marketSlug)],
  ] as const) {
    const link = chip.getByRole('link');
    await expect(link).toHaveText(new RegExp(`${end}$`));
    expect(
      await link.evaluate((a) => a.scrollWidth > a.clientWidth || a.scrollHeight > a.clientHeight),
      `${end} is cut`,
    ).toBe(false);
    await expect(link).toHaveAttribute('href', new RegExp(`${end}$`));
    await expect(link).toHaveAttribute('title', new RegExp(`${end}$`));
    await expect(chip.getByRole('button', { name: 'Copy' })).toBeVisible();
  }
});

test('where the rail cannot hold one row, the address and the next step share the second', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await page.setViewportSize({ width: TOO_NARROW_FOR_ONE_ROW_PX, height: 900 });
  await page.goto(marketSetupPath(marketId, 'applications'));

  const spine = await box(page.getByTestId('phase-rail-spine'));
  const chip = await box(page.getByTestId('phase-rail-vendor-page'));
  const next = await box(page.getByTestId('phase-transition-assignment'));
  expect(chip.y).toBeGreaterThan(spine.y + spine.height);
  expect(Math.abs(middle(next) - middle(chip))).toBeLessThan(4);
});

test('every page of a market puts its frame in the same place, flows included', async ({
  authenticatedPage: page,
  request,
}) => {
  const draft = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const open = await seedApplicantMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);

  const plan = await frameOn(page, marketSetupPath(draft.marketId, 'setup'));
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter),
  ).toBe('stable');

  for (const path of [
    marketSetupPath(draft.marketId, 'form'),
    marketSetupPath(draft.marketId, 'start-from-csv'),
    marketScreenPath(draft.marketId, 'layout'),
    marketSetupPath(open.marketId, 'applications'),
    marketScreenPath(open.marketId, 'import'),
  ]) {
    expect(await frameOn(page, path), path).toEqual(plan);
    await expect(page.getByTestId('phase-rail'), path).toBeVisible();
  }
});

const SETUP_CONTENT = [
  { tab: 'setup', testid: 'plan-card-dates', wide: true },
  { tab: 'form', testid: 'form-steps', wide: true },
  { tab: 'applications', testid: 'market-setup-applications-condition', wide: false },
  { tab: 'settings', testid: 'assignment-card-priority', wide: false },
] as const;

for (const width of [1440, 1100]) {
  test(`every Market Setup page keeps the frame's 24px gutter at ${width}`, async ({
    authenticatedPage: page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const draft = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const open = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    for (const { tab, testid, wide } of SETUP_CONTENT) {
      const marketId = tab === 'applications' ? open.marketId : draft.marketId;
      await frameOn(page, marketSetupPath(marketId, tab));
      const card = await box(page.getByTestId('market-frame-card'));
      const content = await box(page.getByTestId(testid));
      expect.soft(content.x - card.x, tab).toBeCloseTo(24, 0);
      if (wide)
        expect.soft(card.x + card.width - (content.x + content.width), tab).toBeCloseTo(24, 0);
    }

    await page.goto(marketSetupPath(draft.marketId, 'setup'));
    await page.getByTestId('setup-location-add-button').click();
    await page.getByTestId('setup-location-name-input-0').fill('Pier Hall');
    const saved = await box(page.getByTestId('market-setup-plan-saved'));
    const card = await box(page.getByTestId('market-frame-card'));
    expect(card.x + card.width - (saved.x + saved.width)).toBeCloseTo(24, 0);
  });
}

test('a market on its way shows the frame it will fill, and one that is missing no bar at all', async ({
  authenticatedPage: page,
  request,
}) => {
  const draft = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/api/markets/${draft.marketId}`, async (route) => {
    await held;
    await route.continue();
  });

  await page.goto(marketScreenPath(draft.marketId, 'vendors'));
  await expect(page.getByTestId('market-arrival-loading')).toBeVisible();
  const topBar = page.getByTestId('app-bar');
  await expect(topBar.getByTestId('market-bar-loading')).toBeVisible();
  release();
  await expect(topBar.getByTestId('market-bar-title')).toHaveText(draft.marketName);
  await expect(page.getByTestId('market-bar-loading')).toHaveCount(0);

  await page.goto(marketScreenPath('no-such-market', 'vendors'));
  await expect(page.getByTestId('market-arrival-missing')).toBeVisible();
  await expect(page.getByTestId('market-bar')).toHaveCount(0);
  await expect(topBar.getByTestId('app-bar-logo')).toBeVisible();
  await expect(page.getByTestId('market-bar-title')).toHaveCount(0);
  await expect(page.getByTestId('market-bar-loading')).toHaveCount(0);
});
