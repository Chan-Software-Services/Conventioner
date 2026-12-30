import { randomUUID } from 'node:crypto';
import type { Locator, Route } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPhaseMarket, transitionMarket } from './helpers/seedPhaseMarket';
import {
  approvedVendorApplication,
  insertApplications,
  seedApplication,
  seedApprovedVendor,
} from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';
import { ensureTestOrg, SEED_MARKET_DATE, seedMarketWithVendors } from './helpers/seeds';
import { marketScreenPath } from './helpers/marketScreens';
import { mongoEval } from './helpers/mongo';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { rowLayout } from './helpers/barLedger';
import { placeLink } from './helpers/topBar';
import { withUser } from './helpers/withUser';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { MarketsPage } from './pages/MarketsPage';
import { StatsPage } from './pages/StatsPage';
import { saveApplicationForm } from './helpers/saveApplicationForm';

const VIEWER = { email: 'e2e-stats-viewer@example.com', password: 'e2estatsviewer1' };

function seedApplied(marketId: string, email: string, status: string, submittedAt: string) {
  seedApplication(
    marketId,
    email,
    { name: 'Stats Vendor', category: 'Crafts' },
    {
      status,
      submittedAt,
    },
  );
}

function openedOn(marketId: string, enteredAt: string) {
  mongoEval(
    `db.markets.updateOne({id: ${JSON.stringify(marketId)}}, ` +
      `{$set: {"phaseHistory.$[opening].enteredAt": ${JSON.stringify(enteredAt)}}}, ` +
      `{arrayFilters: [{"opening.phase": "applications"}]})`,
  );
}

function seedAddedByHand(marketId: string, email: string) {
  const now = new Date().toISOString();
  mongoEval(
    `db.applications.insertOne(${JSON.stringify({
      id: randomUUID(),
      market_id: marketId,
      applicant_email: email,
      form_data: { full_name: 'Walk-in Wares' },
      status: 'reviewer_approved',
      application_type: 'main',
      verdict_by: { kind: 'person', email: TEST_USER.email },
      verdict_at: now,
      added_by: { email: TEST_USER.email },
      added_at: now,
      submitted_at: now,
      updated_at: now,
    })})`,
  );
}

test.use({ timezoneId: 'America/Vancouver' });

test('the Stats tab counts who applied as the Applications tab does, for anyone who reads it', async ({
  authenticatedPage: page,
  browser,
  request,
}) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  openedOn(marketId, '2026-08-31T16:00:00Z');
  await page.clock.setFixedTime(new Date('2026-09-05T12:00:00-07:00'));
  seedApplied(marketId, 'nadia@ember.test', 'open', '2026-09-01T12:00:00Z');
  seedApplied(marketId, 'theo@thistle.test', 'open', '2026-09-01T19:00:00Z');
  seedApplied(marketId, 'ines@loom.test', 'needs_follow_up', '2026-09-02T12:00:00Z');
  seedApplied(marketId, 'omar@kiln.test', 'reviewer_approved', '2026-09-03T12:00:00Z');
  seedApplied(marketId, 'priya@weft.test', 'reviewer_approved', '2026-09-03T15:00:00Z');
  seedApplied(marketId, 'lena@forge.test', 'reviewer_rejected', '2026-09-03T18:00:00Z');
  seedAddedByHand(marketId, 'walk.in@example.com');
  await grantMarketRole(request, marketId, VIEWER, 'viewer');

  const stats = new StatsPage(page);
  await page.goto(marketScreenPath(marketId, 'applications'));
  await page.getByTestId('market-bar-tab-stats').click();
  await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/stats$`));
  await expect(page.getByTestId('market-bar-tab-stats')).toHaveClass(/active/);
  await expect(stats.total).toHaveText('7 applications in all, 1 of them added by hand');

  await expect(stats.overTimePlot).toHaveAttribute(
    'aria-label',
    '6 applications from Aug 31 to Sep 5, 2026, most on Sep 3: 3',
  );
  await expect(stats.overTimePlot).toHaveAttribute('role', 'img');
  await expect(stats.overTimeColumns).toHaveCount(6);
  await expect(stats.overTimeAxis).toHaveText(/Aug 31\s*Sep 5/);
  await expect(stats.overTimeMost).toHaveText('3');
  await page.setViewportSize({ width: 1280, height: 900 });
  const spread = await plotAndColumns(stats);
  expect(spread.plot.width).toBeGreaterThan(spread.card.width - 40);
  expect(spread.columns[0]!.left).toBeCloseTo(spread.plot.left, 0);
  expect(spread.columns[spread.columns.length - 1]!.right).toBeCloseTo(spread.plot.right, 0);
  for (const column of spread.columns) expect(column.width).toBeLessThanOrEqual(48);

  await expect(stats.overTimeRows.first()).toBeHidden();
  await stats.overTimeNumbers.getByText('Numbers by day').click();
  await expect(stats.overTimeRows).toHaveText([
    /Mon, Aug 31, 2026\s*0/,
    /Tue, Sep 1, 2026\s*2/,
    /Wed, Sep 2, 2026\s*1/,
    /Thu, Sep 3, 2026\s*3/,
    /Fri, Sep 4, 2026\s*0/,
    /Sat, Sep 5, 2026\s*0/,
  ]);

  const expected: Record<string, number> = {
    undecided: 2,
    needs_follow_up: 1,
    reviewer_approved: 3,
    reviewer_rejected: 1,
  };
  await expect(stats.statusBar).toHaveAttribute('aria-hidden', 'true');
  await expect(stats.statusBarParts).toHaveCount(4);
  await expect(stats.status('undecided')).toHaveText('Open: 2, 29% of applications');
  for (const [value, count] of Object.entries(expected)) {
    await expect(stats.statusCount(value)).toHaveText(String(count));
  }

  const all = new ApplicationsAllPage(page);
  for (const [value, count] of Object.entries(expected)) {
    await stats.goto(marketId);
    await stats.status(value).click();
    await expect(page).toHaveURL(new RegExp(`/applications\\?.*status=${value}`));
    await expect(all.count).toHaveText(`${count} of 7 applications`);
    await expect(all.rows).toHaveCount(count);
  }

  await withUser(browser, VIEWER.email, VIEWER.password, async (viewer) => {
    const theirs = new StatsPage(viewer);
    await theirs.goto(marketId);
    await expect(theirs.total).toHaveText('7 applications in all, 1 of them added by hand', {
      timeout: 15000,
    });
    await expect(theirs.overTimePlot).toHaveAttribute('aria-label', /^6 applications from Aug 31/);
    await expect(theirs.statusCount('reviewer_approved')).toHaveText('3');
  });
});

test('a review status with nobody in it is told, and not linked', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  seedApplied(marketId, 'nadia@ember.test', 'open', new Date().toISOString());

  const stats = new StatsPage(page);
  await stats.goto(marketId);
  await expect(stats.statusCount('undecided')).toHaveText('1', { timeout: 15000 });
  await expect(stats.status('undecided')).toHaveRole('link');
  await expect(stats.statusBarParts).toHaveCount(1);
  for (const empty of ['needs_follow_up', 'reviewer_approved', 'reviewer_rejected']) {
    await expect(stats.statusCount(empty)).toHaveText('0');
    await expect(stats.status(empty).locator('xpath=self::a')).toHaveCount(0);
  }
  await expect(page.getByRole('link', { name: /^Approved/ })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const height = (line: Locator) =>
    line.evaluate((element) => element.getBoundingClientRect().height);
  expect(await height(stats.status('undecided'))).toBeGreaterThanOrEqual(44);
  for (const empty of ['needs_follow_up', 'reviewer_approved', 'reviewer_rejected']) {
    expect(await height(stats.status(empty))).toBeLessThan(32);
  }
  await expect(stats.overTimeColumns).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  const lone = await plotAndColumns(stats);
  const middle = (box: { left: number; right: number }) => (box.left + box.right) / 2;
  expect(lone.plot.width).toBeGreaterThan(lone.card.width - 40);
  expect(middle(lone.columns[0]!)).toBeCloseTo(middle(lone.plot), 0);
  expect(middle(lone.axis)).toBeCloseTo(middle(lone.plot), 0);
});

async function plotAndColumns(stats: StatsPage) {
  const rect = (element: Element) => {
    const { left, right, width } = element.getBoundingClientRect();
    return { left, right, width };
  };
  return {
    card: await stats.overTime.evaluate(rect),
    plot: await stats.overTimePlot.evaluate(rect),
    columns: await stats.overTimeColumns.evaluateAll((all) =>
      all.map((element) => {
        const { left, right, width } = element.getBoundingClientRect();
        return { left, right, width };
      }),
    ),
    axis: await stats.overTimeAxis.locator('span').first().evaluate(rect),
  };
}

test('a market nobody has applied to says so, in draft', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const stats = new StatsPage(page);
  await stats.goto(marketId);
  await expect(stats.none).toHaveText('Nobody has applied yet.', { timeout: 15000 });

  await expect(stats.roomRows('days')).toHaveText(['Friday, May 1, 2099: 5 tables']);
  await expect(stats.roomCard('days').getByTestId('stats-room-row-bar')).toHaveCount(0);
  await expect(stats.roomCard('tiers')).toHaveCount(0);
});

test("a history jump to another market's Stats draws none of the first market's figures, while it counts or once it fails", async ({
  authenticatedPage: page,
  request,
}) => {
  const seedOpen = async (applicants: number) => {
    const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'applications');
    for (let at = 0; at < applicants; at += 1) {
      seedApplied(
        seed.marketId,
        `jump-${at}-${seed.marketId}@example.com`,
        'open',
        new Date().toISOString(),
      );
    }
    return seed;
  };
  const jumpedTo = await seedOpen(1);
  const here = await seedOpen(3);
  const stats = new StatsPage(page);
  const position = () => page.evaluate(() => (history.state as { position: number }).position);

  await stats.goto(jumpedTo.marketId);
  await expect(stats.total).toContainText('1 application', { timeout: 15000 });
  const jumpedToAt = await position();
  await placeLink(page, 'Markets').click();
  const markets = new MarketsPage(page);
  await markets.narrowTo(here.marketName);
  await markets.card(here.marketName).getByTestId('market-card-name').getByRole('button').click();
  await expect(page).toHaveURL(new RegExp(`/markets/${here.marketId}/`));
  await page.getByTestId('market-bar-tab-stats').click();
  await expect(stats.total).toContainText('3 applications', { timeout: 15000 });
  await expect(stats.headline('applied')).toHaveText('3 applied');
  await expect(stats.room).toBeVisible();
  const hereAt = await position();

  const held: Route[] = [];
  await page.route(new RegExp(`/markets/${jumpedTo.marketId}/stats$`), (route) => {
    held.push(route);
  });
  await page.evaluate((delta) => history.go(delta), jumpedToAt - hereAt);
  await expect(page).toHaveURL(new RegExp(`${marketScreenPath(jumpedTo.marketId, 'stats')}$`));
  await expect.poll(() => held.length).toBe(1);
  await expect(page.getByTestId('market-bar-title')).toHaveText(jumpedTo.marketName);
  await expect(stats.counting).toBeVisible();
  await expect(stats.strip).toHaveCount(0);
  await expect(stats.total).toHaveCount(0);
  await expect(stats.room).toHaveCount(0);

  await held[0]!.fulfill({ status: 500, json: { error: 'Something went wrong.' } });
  await expect(stats.error).toBeVisible();
  await expect(stats.strip).toHaveCount(0);
  await expect(stats.total).toHaveCount(0);
  await expect(stats.room).toHaveCount(0);
  await expect(stats.answers).toHaveCount(0);
});

const SAT = '2099-08-01';
const SUN = '2099-08-02';
const TWO_TIERS = {
  priority: [],
  marketDates: [{ date: SAT }, { date: SUN }],
  tiers: [
    { id: 1, name: 'Gold' },
    { id: 2, name: 'Silver' },
  ],
  locations: [{ name: 'Main Hall' }],
  sections: [
    { name: 'Hall A', location: { name: 'Main Hall' }, tier: { id: 1, name: 'Gold' }, count: 3 },
    { name: 'Hall B', location: { name: 'Main Hall' }, tier: { id: 2, name: 'Silver' }, count: 4 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
};

test('the room reads each day and tier as the tables asked against the plan, past them in the attention fill', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  mongoEval(
    `db.markets.updateOne({id: ${JSON.stringify(marketId)}}, ` +
      `{$set: {setupObject: ${JSON.stringify(TWO_TIERS)}}})`,
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const vendor = (n: number, answers: Parameters<typeof approvedVendorApplication>[2]) =>
    approvedVendorApplication(marketId, `room-${n}@vendor.test`, answers);
  insertApplications([
    ...[1, 2, 3, 4, 5, 6].map((n) => vendor(n, { dates: [SAT, SUN], tiers: ['Gold'] })),
    ...[7, 8, 9].map((n) =>
      vendor(n, { dates: [SAT], tiers: ['Gold', 'Silver'], tableChoice: 'half' }),
    ),
    vendor(10, { dates: [SUN], tiers: ['Silver'], tableChoice: 'either' }),
    { ...vendor(11, { dates: [SAT, SUN], tiers: ['Gold'] }), status: 'reviewer_rejected' },
  ]);

  const stats = new StatsPage(page);
  await stats.goto(marketId);

  await expect(stats.roomRows('days')).toHaveText(
    [
      'Saturday, August 1, 2099: 7.5 asking, 7 tables',
      'Sunday, August 2, 2099: 7 asking, 7 tables',
    ],
    { timeout: 15000 },
  );
  await expect(stats.roomCard('days')).toContainText(
    'A ceiling: someone available three days who wants at most two counts on all three.',
  );
  await expect(stats.roomRows('tiers')).toHaveText([
    'Gold: 13.5 asking, 6 table-days',
    'Silver: 2.5 asking, 8 table-days',
  ]);
  await expect(stats.roomCard('tiers')).toContainText(
    'A vendor who accepts two tiers on a day counts in both.',
  );

  const past = (id: 'days' | 'tiers', n: number) =>
    stats.roomRows(id).nth(n).getByTestId('stats-room-row-past');
  await expect(past('days', 0)).toBeVisible();
  await expect(past('days', 1)).toHaveCount(0);
  await expect(past('tiers', 0)).toBeVisible();
  await expect(past('tiers', 1)).toHaveCount(0);
  await expect(stats.roomRows('days').first().getByTestId('stats-room-row-bar')).toHaveAttribute(
    'aria-hidden',
    'true',
  );

  await page.setViewportSize({ width: 1280, height: 900 });
  const [days, tiers] = await Promise.all([
    stats.roomCard('days').boundingBox(),
    stats.roomCard('tiers').boundingBox(),
  ]);
  expect(Math.abs(days!.y - tiers!.y)).toBeLessThan(1);
  expect(tiers!.x).toBeGreaterThan(days!.x + days!.width);
});

const EIGHT_DAYS = Array.from({ length: 8 }, (_, i) => `2099-05-${String(1 + i).padStart(2, '0')}`);
const FILL_PLAN = {
  priority: [],
  marketDates: EIGHT_DAYS.map((date) => ({ date })),
  tiers: [
    { id: 1, name: 'Gold' },
    { id: 2, name: 'Silver' },
  ],
  locations: [{ name: 'Main Hall' }],
  sections: [
    {
      name: 'North Wing',
      location: { name: 'Main Hall' },
      tier: { id: 1, name: 'Gold' },
      count: 3,
    },
    { name: 'Landing', location: { name: 'Main Hall' }, tier: { id: 2, name: 'Silver' }, count: 2 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: 2, maxHalfTableProportionPerSection: 50 },
};

test('how full reads each section on each day as its tables used, totalled, and scrolls in its own box on a phone', async ({
  authenticatedPage: page,
  request,
}) => {
  const [first, second] = EIGHT_DAYS as [string, string];
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { dates: EIGHT_DAYS },
  );
  for (const email of ['carol@example.com', 'dan@example.com']) {
    seedApprovedVendor(marketId, email, { dates: EIGHT_DAYS, tiers: ['Gold'] });
  }
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, FILL_PLAN);
  const stats = new StatsPage(page);
  await stats.goto(marketId);
  await expect(stats.total).toBeVisible({ timeout: 15000 });
  await expect(stats.fill).toHaveCount(0);

  for (const toPhase of ['applications', 'assignment']) {
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, toPhase);
  }
  for (const [email, date, table, choice] of [
    ['alice@example.com', first, 'North Wing 1', 'Full Table'],
    ['carol@example.com', first, 'North Wing 2', 'Half Table (Left)'],
    ['dan@example.com', first, 'North Wing 3', 'Full Table'],
    ['bob@example.com', first, 'Landing 1', 'Full Table'],
    ['alice@example.com', second, 'North Wing 1', 'Full Table'],
  ]) {
    const res = await request.put(`${BACKEND_URL}/markets/${marketId}/placements`, {
      data: { email, date, table_code: table, table_choice: choice },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await stats.goto(marketId);
  await expect(stats.fill).toBeVisible({ timeout: 15000 });
  const grid = stats.fill.getByRole('table', {
    name: "Tables used of each section's tables, each day",
  });
  await expect(grid.getByRole('columnheader')).toHaveText([
    'Section',
    ...EIGHT_DAYS.map((date) => `May ${Number(date.slice(-2))}, 2099`),
  ]);
  await expect(grid.getByRole('rowheader')).toHaveText([
    'North Wing, Gold',
    'Landing, Silver',
    'All sections',
  ]);
  const idle = Array(6).fill(['0/3', 'none']);
  expect(await stats.fillCells('North Wing')).toEqual([['3/3', 'full'], ['1/3', 'third'], ...idle]);
  expect(await stats.fillCells('Landing')).toEqual([
    ['1/2', 'two-thirds'],
    ['0/2', 'none'],
    ...Array(6).fill(['0/2', 'none']),
  ]);
  expect(await stats.fillCells('total')).toEqual([
    ['4/5', 'nearly'],
    ['1/5', 'third'],
    ...Array(6).fill(['0/5', 'none']),
  ]);
  await expect(grid.getByRole('cell').first()).toHaveAccessibleName(/3 of 3 used, full/);
  await expect(stats.headline('used')).toHaveText('5 of 40 table-days used');
  const edges = (element: Element) => element.getBoundingClientRect().right;
  const tableEnd = await grid.evaluate(edges);
  const cardEnd = await stats.fillCard.evaluate(edges);
  expect(cardEnd - tableEnd).toBeLessThanOrEqual(20);
  expect(cardEnd).toBeLessThan(await stats.fill.getByRole('heading', { level: 2 }).evaluate(edges));

  await page.setViewportSize({ width: 390, height: 844 });
  const scroller = stats.fillScroller;
  await expect
    .poll(() => scroller.evaluate((box) => box.scrollWidth - box.clientWidth))
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  const name = grid.getByRole('rowheader').first();
  const before = (await name.boundingBox())!.x;
  const firstDay = grid.getByRole('columnheader').nth(1);
  const dayBefore = (await firstDay.boundingBox())!.x;
  await scroller.evaluate((box) => box.scrollTo({ left: box.scrollWidth }));
  await expect.poll(async () => (await firstDay.boundingBox())!.x).toBeLessThan(dayBefore);
  expect(Math.abs((await name.boundingBox())!.x - before)).toBeLessThan(1);
});

test('the bar holds seven tabs at 1280 and at 1000 under a 60-character name, which alone gives way, and scrolls them on a phone', async ({
  authenticatedPage: page,
  request,
}) => {
  await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const unique = String(Date.now());
  const name = `${'The Riverside Night Market of Handmade Goods and Small Batch Makers'.slice(
    0,
    59 - unique.length,
  )} ${unique}`;
  expect(name).toHaveLength(60);
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { name, intakeMode: 'form' },
  );

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(marketScreenPath(marketId, 'stats'));
  const title = page.getByTestId('market-bar-title');
  await expect(title).toHaveAttribute('title', name, { timeout: 15000 });
  const tabs = page.locator('[data-testid^="market-bar-tab-"]');
  await expect(tabs).toHaveCount(7);
  await expect(page.getByTestId('market-bar-tab-form')).toHaveText('Application Form');

  for (const [width, nameEllipsed] of [
    [1280, false],
    [1000, true],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const bars = await page.evaluate(() => {
      const nav = document.querySelector('[data-testid="market-bar-tabs"]') as HTMLElement;
      const top = document.querySelector('[data-testid="app-bar"]') as HTMLElement;
      const name = top.querySelector('[data-testid="market-bar-title"]') as HTMLElement;
      const tabs = Array.from(
        nav.querySelectorAll<HTMLElement>('[data-testid^="market-bar-tab-"]'),
      ).map((tab) => {
        const box = tab.getBoundingClientRect();
        const label = tab.firstElementChild!.getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(tab).lineHeight);
        return { top: Math.round(box.top), lines: Math.round(label.height / lineHeight) };
      });
      return {
        tabsFit: nav.scrollWidth <= nav.clientWidth,
        topBarFits: top.scrollWidth <= top.clientWidth,
        nameEllipsed: name.scrollWidth > name.clientWidth,
        tops: new Set(tabs.map((tab) => tab.top)).size,
        lines: tabs.map((tab) => tab.lines),
      };
    });
    expect(bars, `at ${width}`).toEqual({
      tabsFit: true,
      topBarFits: true,
      nameEllipsed,
      tops: 1,
      lines: [1, 1, 1, 1, 1, 1, 1],
    });
    await expect(page.getByTestId('market-bar-tab-stats')).toBeInViewport({ ratio: 1 });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(marketScreenPath(marketId, 'stats'));
  const stats = page.getByTestId('market-bar-tab-stats');
  await expect(stats).toBeAttached({ timeout: 15000 });
  const phone = await page.evaluate(() => {
    const nav = document.querySelector('[data-testid="market-bar-tabs"]') as HTMLElement;
    return {
      navScrolls: nav.scrollWidth > nav.clientWidth,
      pageScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  expect(phone.navScrolls, 'seven tabs fit a phone, so nothing here was measured').toBe(true);
  expect(phone.pageScrolls, 'the page scrolls sideways on a phone').toBe(false);
  await stats.scrollIntoViewIfNeeded();
  await expect(stats).toBeInViewport({ ratio: 1 });
});

const SELLING = 'What will you sell at the fair?';

test('a chart per choice question counts each option, groups "Other", and narrows to the approved and the assigned', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await saveApplicationForm(request, BACKEND_URL, marketId, {
    fields: [
      { key: 'business', label: 'Business name', type: 'text', options: [], order: 0 },
      {
        key: 'selling',
        label: SELLING,
        type: 'multi_select',
        options: ['Prints', 'Stickers', 'Jewelry', 'Ceramics'],
        order: 1,
      },
      {
        key: 'first_market',
        label: 'Is this your first market with us?',
        type: 'select',
        options: ['Yes', 'No'],
        order: 2,
      },
    ],
  });
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');

  const applicant = (email: string, status: string, selling: string[], firstMarket: string) => ({
    ...approvedVendorApplication(marketId, email, {
      dates: [SEED_MARKET_DATE],
      tiers: ['Gold'],
      extra: { business: email.split('@')[0], selling, first_market: firstMarket },
    }),
    status,
  });
  insertApplications([
    applicant('nadia@ember.test', 'reviewer_rejected', ['Prints', 'Stickers'], 'Yes'),
    applicant('theo@thistle.test', 'reviewer_approved', ['Prints', 'Hand-bound zines'], 'No'),
    applicant('omar@kiln.test', 'reviewer_approved', ['Jewelry', 'Candles', 'Soap'], 'Yes'),
    applicant('priya@weft.test', 'reviewer_approved', ['Prints'], 'No'),
    applicant('lena@forge.test', 'reviewer_rejected', ['Stickers'], 'Yes'),
  ]);
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'assignment');
  const stats = new StatsPage(page);

  await page.goto(`${marketScreenPath(marketId, 'stats')}?among=assigned`);
  await expect(page.getByTestId('stats-among-nobody')).toHaveText('Nobody is assigned yet.', {
    timeout: 15000,
  });
  await expect(stats.amongCount).toHaveText('0 of 5');
  await expect(stats.questions).toHaveCount(0);

  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok(), await run.text()).toBeTruthy();
  const seats = ((await run.json()).assignmentObject.vendorAssignments ?? []) as {
    email: string;
    tableCode: string;
  }[];
  const priyas = seats.find((seat) => seat.email === 'priya@weft.test');
  expect(priyas, 'the run did not seat Priya').toBeTruthy();
  const freed = await request.delete(`${BACKEND_URL}/markets/${marketId}/placements`, {
    data: { email: 'priya@weft.test', date: SEED_MARKET_DATE },
  });
  expect(freed.ok(), await freed.text()).toBeTruthy();
  const placed = await request.put(`${BACKEND_URL}/markets/${marketId}/placements`, {
    data: {
      email: 'lena@forge.test',
      date: SEED_MARKET_DATE,
      table_code: priyas!.tableCode,
      table_choice: 'Full Table',
    },
  });
  expect(placed.ok(), await placed.text()).toBeTruthy();

  await stats.goto(marketId);

  await expect(stats.questions).toHaveCount(2, { timeout: 15000 });
  await expect(stats.question('selling').getByRole('heading')).toHaveText(SELLING);
  await expect(stats.question('business')).toHaveCount(0);
  await expect(stats.amongCount).toHaveText('5 of 5');
  await expect(stats.among('all')).toHaveAttribute('aria-pressed', 'true');

  const expectCounts = async (key: string, counts: [string, number][]) => {
    await expect(stats.answerRows(key)).toHaveCount(counts.length);
    for (const [answer, count] of counts) {
      await expect(stats.answerCount(key, answer)).toHaveText(String(count));
    }
  };

  await expectCounts('selling', [
    ['Prints', 3],
    ['Stickers', 2],
    ['Jewelry', 1],
    ['Ceramics', 0],
    ['other', 2],
  ]);
  await expect(stats.answerRows('selling')).toHaveText([
    /^Prints.*3.*60%/,
    /^Stickers.*2.*40%/,
    /^Other.*2.*40%/,
    /^Jewelry.*1.*20%/,
    /^Ceramics.*0.*0%/,
  ]);
  await expectCounts('first_market', [
    ['Yes', 3],
    ['No', 2],
  ]);
  await expect(stats.answerRows('selling').first()).not.toHaveAttribute('href');

  await stats.among('approved').click();
  await expect(page).toHaveURL(/[?&]among=approved/);
  await expect(stats.amongCount).toHaveText('3 of 5');
  await expectCounts('selling', [
    ['Prints', 2],
    ['Stickers', 0],
    ['Jewelry', 1],
    ['Ceramics', 0],
    ['other', 2],
  ]);
  await expectCounts('first_market', [
    ['Yes', 1],
    ['No', 2],
  ]);

  await stats.among('assigned').click();
  await expect(page).toHaveURL(/[?&]among=assigned/);
  await expect(stats.amongCount).toHaveText('3 of 5');
  await expectCounts('selling', [
    ['Prints', 1],
    ['Stickers', 1],
    ['Jewelry', 1],
    ['Ceramics', 0],
    ['other', 2],
  ]);
  await expectCounts('first_market', [
    ['Yes', 2],
    ['No', 1],
  ]);

  await page.reload();
  await expect(stats.among('assigned')).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });
  await expect(stats.answerCount('selling', 'Stickers')).toHaveText('1');
  await stats.among('all').click();
  await expect(page).not.toHaveURL(/among=/);
  await expect(stats.answerCount('selling', 'Prints')).toHaveText('3');
});

const GOODS = [
  'Candles',
  'Soap',
  'Zines',
  'Pins',
  'Patches',
  'Tote bags',
  'Mugs',
  'Planters',
  'Earrings',
  'Prints',
  'Stickers',
  'Ceramics',
];
const GOODS_QUESTION = 'What goods will you bring?';

test('a question of more than eight answers folds past eight, most chosen first, each one line at a desk', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await saveApplicationForm(request, BACKEND_URL, marketId, {
    fields: [
      { key: 'goods', label: GOODS_QUESTION, type: 'multi_select', options: GOODS, order: 0 },
    ],
  });
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  insertApplications(
    GOODS.map((_, at) =>
      approvedVendorApplication(marketId, `goods-${at + 1}@example.com`, {
        dates: [SEED_MARKET_DATE],
        tiers: ['Gold'],
        extra: { goods: GOODS.slice(GOODS.length - 1 - at) },
      }),
    ),
  );

  await page.setViewportSize({ width: 1280, height: 900 });
  const stats = new StatsPage(page);
  await stats.goto(marketId);
  const rows = stats.answerRows('goods');
  const byCount = [...GOODS].reverse();
  await expect(rows).toHaveCount(8, { timeout: 15000 });
  await expect(rows).toHaveText(
    byCount.slice(0, 8).map((good, at) => new RegExp(`^${good}.*${12 - at}`)),
  );
  const fold = stats.question('goods').getByTestId('stats-answer-fold');
  await expect(fold).toHaveText(`4 more answers to ${GOODS_QUESTION}`);

  const section = (await stats.answers.boundingBox())!;
  const card = (await stats.question('goods').boundingBox())!;
  expect(card.width, 'the lone card is half the page').toBeLessThanOrEqual(section.width / 2);
  for (const row of await rows.all()) {
    expect(await rowLayout(row), await row.innerText()).toBe('one line');
    const bar = (await row.getByTestId('stats-answer-bar').boundingBox())!;
    expect(bar.width, 'a bar is shorter than half the page').toBeLessThan(section.width / 2);
  }

  await fold.click();
  await expect(rows).toHaveCount(12);
  await expect(rows).toHaveText(byCount.map((good, at) => new RegExp(`^${good}.*${12 - at}`)));
  await expect(fold).toHaveText(`Show fewer answers to ${GOODS_QUESTION}`);
  await fold.click();
  await expect(rows).toHaveCount(8);
  await expect(fold).toBeFocused();
});
