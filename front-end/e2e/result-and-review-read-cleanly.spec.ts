import type { Locator } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, oneByOnePath } from './helpers/marketScreens';
import { SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { seedApplication, seedApprovedVendor } from './helpers/seedApplication';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { savePlan } from './helpers/savePlan';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';

test.use({ viewport: { width: 1440, height: 900 } });

const GOLD = { id: 1, name: 'Gold' };

const width = (locator: Locator) =>
  locator.evaluate((el) => Math.round(el.getBoundingClientRect().width));

test('every seat is one width, an empty table claims no size, and the date chip reads as a date', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const answers = { dates: [SEED_MARKET_DATE], tiers: ['Gold'] };
  seedApprovedVendor(marketId, 'carol@example.com', { ...answers, tableChoice: 'half' });
  seedApprovedVendor(marketId, 'dan@example.com', {
    ...answers,
    tableChoice: 'half',
    fullName: 'Daniela Montgomery-Featherstonehaugh',
  });
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [],
    marketDates: [{ date: SEED_MARKET_DATE }],
    tiers: [GOLD],
    locations: [{ name: 'Main Hall' }],
    sections: [{ name: 'Hall A', location: { name: 'Main Hall' }, tier: GOLD, count: 5 }],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: 50 },
  });
  for (const toPhase of ['applications', 'assignment']) {
    const res = await request.post(`${BACKEND_URL}/markets/${marketId}/transition`, {
      data: { toPhase },
    });
    expect(res.ok(), `to ${toPhase}: ${await res.text()}`).toBeTruthy();
  }
  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok(), await run.text()).toBeTruthy();

  await page.goto(marketScreenPath(marketId, 'assignments'));
  const rows = page.getByTestId('tables-table-row');
  await expect(rows).toHaveCount(5);

  const half = rows.filter({ has: page.locator('[data-vendor-email="carol@example.com"]') });
  const halves = half.getByTestId('tables-seat-occupied');
  await expect(halves).toHaveCount(2);
  expect(await width(halves.nth(0))).toBe(await width(halves.nth(1)));
  const whole = [
    page.locator('[data-vendor-email="alice@example.com"]'),
    page.locator('[data-vendor-email="bob@example.com"]'),
  ];
  expect(await width(whole[0])).toBe(await width(whole[1]));

  const empty = rows.filter({ has: page.getByTestId('tables-seat-empty') });
  await expect(empty.getByTestId('tables-table-choice')).toHaveCount(0);
  const taken = half.getByTestId('tables-table-choice');
  await expect(taken).toHaveText('Half Table');
  expect(await taken.evaluate((el) => getComputedStyle(el).textTransform)).not.toBe('uppercase');

  await page.getByTestId('tables-filter-date').selectOption(SEED_MARKET_DATE);
  await expect(page.getByTestId('tables-filter-chip-date')).toContainText(
    'Date: Friday, May 1, 2099',
  );
});

test('the review card reads as one card, and a verdict is not drawn like the action beside it', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  for (const email of ['nadia@ember.test', 'rafi@kiln.test', 'theo@thistle.test']) {
    seedApplication(marketId, email, {
      business_name: 'Ember Ceramics',
      product_type: 'Stoneware',
      essential_full_name: 'Nadia Ember',
    });
  }
  const highlighted = await request.put(`${BACKEND_URL}/markets/${marketId}/review-highlights`, {
    data: { keys: ['product_type', 'essential_full_name'] },
  });
  expect(highlighted.ok(), await highlighted.text()).toBeTruthy();

  await page.goto(oneByOnePath(marketId));
  const monitor = new ApplicationMonitorPage(page);
  await monitor.waitForLoaded();

  const labels = await page
    .getByTestId('app-monitor-leading')
    .locator('dt')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
  expect(labels).toHaveLength(2);
  expect(new Set(labels).size, 'an essential and a custom label are drawn alike').toBe(1);

  const keyBorder = (button: Locator) =>
    button.locator('kbd').evaluate((el) => {
      const kbd = getComputedStyle(el);
      const ground = getComputedStyle(el.parentElement!).backgroundColor;
      return { border: kbd.borderTopColor, ground };
    });
  const next = await keyBorder(monitor.nextButton);
  expect(next.border).not.toBe(next.ground);
  expect(next.border).not.toMatch(/rgba\(255, 255, 255/);

  await monitor.approveButton.click();
  await monitor.rejectButton.click();
  await monitor.openDecided();
  const verdict = (label: string) =>
    monitor.decidedRows.filter({
      has: page.getByTestId('app-monitor-decided-status').getByText(label, { exact: true }),
    });
  const rejected = verdict('Rejected');
  const status = rejected.getByTestId('app-monitor-decided-status');
  const instead = rejected.getByTestId('app-monitor-decided-approve-button');
  const fill = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(status).toHaveClass(/chip--destructive/);
  expect(await fill(status)).not.toBe(await fill(instead));
  await expect(verdict('Approved').getByTestId('app-monitor-decided-status')).toHaveClass(
    /chip--positive/,
  );
});

test('a web address in an answer is a link the reviewer can open, and nothing else is', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  seedApplication(marketId, 'nadia@ember.test', {
    business_name: 'Ember Ceramics',
    product_type: 'Stoneware - see https://ember.test/work. Not javascript:alert(1) though',
    essential_full_name: 'Nadia Ember',
  });

  await page.goto(oneByOnePath(marketId));
  const monitor = new ApplicationMonitorPage(page);
  await monitor.waitForLoaded();

  const links = monitor.answers.getByRole('link');
  await expect(links).toHaveCount(1);
  await expect(links.first()).toHaveText('https://ember.test/work');
  await expect(links.first()).toHaveAttribute('href', 'https://ember.test/work');
  await expect(links.first()).toHaveAttribute('target', '_blank');
  await expect(links.first()).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(monitor.answers).toContainText(
    'Stoneware - see https://ember.test/work. Not javascript:alert(1) though',
  );
});
