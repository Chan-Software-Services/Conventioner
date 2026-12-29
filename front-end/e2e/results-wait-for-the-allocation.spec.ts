import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { planSetupObject, seedApplicantMarket } from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { seedApplicationWithStatus } from './helpers/seedPhaseMarket';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { namelessControls } from './helpers/accessibleNames';

const DATE = '2099-08-01';

async function post(request: APIRequestContext, path: string, data: object = {}) {
  const res = await request.post(`${BACKEND_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    data,
  });
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
}

test('publishing waits for a run, then says who will read what before it tells them', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  seedApprovedVendor(market.marketId, 'seated@example.com', {
    dates: [DATE],
    tiers: ['Gold'],
    sections: ['Main Hall', 'Garden'],
  });
  seedApplicationWithStatus(market.marketId, 'reviewer_rejected', 'turned-away@example.com');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(marketSetupPath(market.marketId, 'applications'));
  await expect(page.getByTestId('applications-all')).toBeVisible();
  await expect(page.getByTestId('applications-publish-button')).toHaveCount(0);
  await post(request, `/markets/${market.marketId}/transition`, { toPhase: 'assignment' });

  await page.goto(marketSetupPath(market.marketId, 'applications'));
  const rail = await page.getByTestId('phase-rail').boundingBox();
  const more = await page.getByTestId('phase-rail-menu-button').boundingBox();
  expect(more!.x + more!.width).toBeLessThanOrEqual(rail!.x + rail!.width);
  const publish = page.getByTestId('applications-publish-button');
  await expect(publish).toBeDisabled();
  await expect(page.getByTestId('applications-publish-hint')).toHaveText(
    'Allocate tables first: results tell each applicant whether they have a table.',
  );

  await post(request, `/markets/${market.marketId}/assignment`);
  await page.reload();
  await expect(page.getByTestId('phase-transition-market_days')).toBeDisabled();
  await expect(page.getByTestId('phase-rail-next')).toContainText(
    'Vendors have not been told whether they have a table.',
  );
  await expect(publish).toBeEnabled();
  await publish.click();
  const confirm = page.getByTestId('publish-results-window');
  expect(await namelessControls(page), 'the publish results dialog').toEqual([]);
  await expect(confirm).toContainText('1 vendor will read "You have a table"');
  await expect(confirm).toContainText('1 will read "You did not get assigned"');
  await confirm.getByTestId('publish-results-submit-button').click();
  await expect(confirm).toBeHidden();
  await expect(page.getByTestId('applications-published-badge')).toBeVisible();

  await page.goto(marketSetupPath(market.marketId, 'settings'));
  await expect(page.getByTestId('assignment-rules-settled')).toContainText(
    'Results are published, so the table allocation is settled',
  );
  await expect(page.getByTestId('market-setup-assign-button')).toHaveCount(0);
  const seat = { email: 'seated@example.com', date: DATE };
  const freed = await request.delete(`${BACKEND_URL}/markets/${market.marketId}/placements`, {
    data: seat,
  });
  expect(freed.ok(), await freed.text()).toBeTruthy();
  const placed = await request.put(`${BACKEND_URL}/markets/${market.marketId}/placements`, {
    data: { ...seat, table_code: 'Main Hall 1', table_choice: 'Full Table' },
  });
  expect(placed.ok(), await placed.text()).toBeTruthy();
  await page.getByTestId('phase-transition-market_days').click();
  await page.getByTestId('sweep-confirm-submit-button').click();
  await expect(page.getByTestId('phase-rail-current')).toHaveText('Market Days');
});

test('a table assigned by hand is not an allocation: publishing waits until tables are allocated, and the hand assignment is kept', async ({
  authenticatedPage: page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  for (const email of ['pinned@example.com', 'unseated@example.com']) {
    seedApprovedVendor(market.marketId, email, {
      dates: [DATE],
      tiers: ['Gold'],
      sections: ['Main Hall', 'Garden'],
    });
  }
  await post(request, `/markets/${market.marketId}/transition`, { toPhase: 'assignment' });
  const pin = { email: 'pinned@example.com', date: DATE, table_code: 'Main Hall 3' };
  const placed = await request.put(`${BACKEND_URL}/markets/${market.marketId}/placements`, {
    data: { ...pin, table_choice: 'Full Table' },
  });
  expect(placed.ok(), await placed.text()).toBeTruthy();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(marketSetupPath(market.marketId, 'applications'));
  const publish = page.getByTestId('applications-publish-button');
  await expect(publish).toBeDisabled();
  await expect(page.getByTestId('applications-publish-hint')).toHaveText(
    'Only tables assigned by hand are stored. Allocate tables first: allocating keeps them and assigns every other approved vendor, so each applicant is told whether they have a table.',
  );

  await page.goto(marketScreenPath(market.marketId, 'settings'));
  await page.getByTestId('market-setup-assign-button').click();
  await expect(page).toHaveURL(new RegExp(`/markets/${market.marketId}/assignments$`), {
    timeout: 15000,
  });
  const read = await request.get(`${BACKEND_URL}/markets/${market.marketId}`);
  expect(read.ok(), await read.text()).toBeTruthy();
  const { market: stored } = (await read.json()) as {
    market: {
      assignmentObject: { vendorAssignments: { email: string; tableCode: string }[] };
    };
  };
  const seats = stored.assignmentObject.vendorAssignments;
  expect(seats.filter((seat) => seat.email === pin.email).map((seat) => seat.tableCode)).toEqual([
    pin.table_code,
  ]);
  expect(seats.some((seat) => seat.email === 'unseated@example.com')).toBe(true);

  await page.goto(marketSetupPath(market.marketId, 'applications'));
  await expect(publish).toBeEnabled();
  await expect(page.getByTestId('applications-publish-hint')).toHaveText(
    "Vendors read whether they have a table on the market's vendor page. No email is sent.",
  );
});
