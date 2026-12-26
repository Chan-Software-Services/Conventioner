import type { APIRequestContext } from '@playwright/test';
import { test, expect, TEST_USER, NO_ORG_USER, BACKEND_URL, LoginPage } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { seedMarketWithVendors } from './helpers/seeds';
import { savePlan } from './helpers/savePlan';

/**
 * Every sentence says what is true (bugs 16, 17 and 42; E26/F10/S02).
 *
 * Each of these was said to a real organizer on the usage run, and each was false where it was
 * said: a form with 21 questions invited them to "Build the application form", a CSV market
 * promised applications would arrive by themselves, the essential questions left out the two
 * every form asks, an import refusal sent a market in Assignment back to a phase it cannot reach,
 * and the sign-in code was an "OTP".
 */

const PLAN = {
  priority: [],
  marketDates: [{ date: '2099-05-01' }],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
};

async function planned(request: APIRequestContext, marketId: string) {
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, PLAN);
}

test('the plan says what the application form is, not only what it could be', async ({
  authenticatedPage: page,
  request,
}) => {
  const empty = await seedDraftMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  await planned(request, empty.marketId);
  await page.goto(marketSetupPath(empty.marketId, 'setup'));
  await expect(page.getByTestId('plan-form-ready')).toContainText('Build the application form');

  const built = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  await planned(request, built.marketId);
  await page.goto(marketSetupPath(built.marketId, 'setup'));
  await expect(page.getByTestId('plan-form-built')).toContainText(
    'Your application form asks 2 questions of your own',
  );
  await expect(page.getByTestId('plan-form-ready')).toHaveCount(0);

  const open = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    {
      setupObject: planSetupObject(),
    },
  );
  // Past draft, Market Setup is a settled record and says so; the form is its own tab's to describe
  // (E31/F01/S03).
  await page.goto(marketSetupPath(open.marketId, 'setup'));
  await expect(page.getByTestId('plan-setup-settled')).toContainText('The setup is settled');
  await expect(page.getByTestId('plan-card-form')).toHaveCount(0);
});

test('an open market says where its applications come from', async ({
  authenticatedPage: page,
  request,
}) => {
  // The page's line says it on a market's own form; on a Google Form market the rail's sentence
  // says it, just above, and the page says it no second time (T96).
  for (const [intakeMode, says, railSays] of [
    ['form', 'New ones keep arriving here.', null],
    ['csv', null, 'Every imported response is here.'],
  ] as const) {
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode },
    );
    // A Google Form market enters Review holding its imported responses (E38/F04/S01).
    if (intakeMode === 'csv') {
      seedApplicationWithStatus(marketId, 'open', 'imported@example.com');
      await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
    }
    await page.goto(marketSetupPath(marketId, 'applications'));
    const condition = page.getByTestId('market-setup-applications-condition');
    if (railSays) await expect(page.getByTestId('phase-rail-next')).toContainText(railSays);
    if (says) await expect(condition).toContainText(says);
    else await expect(condition).toHaveCount(0);
  }
});

test('the essential questions list both names every form asks', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await planned(request, marketId);
  await page.goto(marketSetupPath(marketId, 'form'));
  const panel = page.getByTestId('essential-fields-panel');
  await expect(panel.getByTestId('essential-item-full-name')).toContainText('Full name');
  await expect(panel.getByTestId('essential-item-preferred-name')).toContainText('Preferred name');
  // And no essential answer is said to be asked by every market: some are a market's to drop.
  await page.getByTestId('form-step-review').click();
  const highlights = page.getByTestId('review-highlights');
  await expect(highlights).not.toContainText('asked by every market');
  await expect(highlights.getByTestId('review-highlight-essential_full_name')).toContainText(
    'essential question',
  );
});

test('a market past review is not sent back to a phase it cannot reach to import', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedMarketWithVendors(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  // The seed's plan is complete, so it may leave draft (E31/F01/S01).
  for (const phase of ['applications', 'assignment']) {
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, phase);
  }
  // The Applications tab offers no import (E38/F04/S03); the import's own address still says why,
  // in words that name no phase it cannot reach.
  await page.goto(marketSetupPath(marketId, 'applications'));
  await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);
  await page.goto(marketScreenPath(marketId, 'import'));
  const reason = page.getByTestId('import-wrong-phase');
  await expect(reason).toContainText('past review, so it takes no more applications');
});

test('a proposal does not call the dates unasked beside the tier grid that answers them', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const grid = 'For each day, choose all table tiers';
  const headers = [
    'Timestamp',
    'Email Address',
    `${grid} [Saturday, October 3]`,
    `${grid} [Saturday, October 10]`,
  ];
  const rows = Array.from(
    { length: 6 },
    (_, i) => `2026/05/0${i + 1} 9:14:03,v${i}@example.test,"Gold, Silver",${i % 2 ? 'Gold' : ''}`,
  );
  await page.goto(`/markets/${marketId}/start-from-csv`);
  await page.getByTestId('start-from-csv-file-input').setInputFiles({
    name: 'responses.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([headers.map((h) => `"${h}"`).join(','), ...rows].join('\n')),
  });
  // The grid's days name no year, so the proposal asks for one first.
  await page.getByTestId('start-from-csv-year-dialog-submit-button').click();
  await expect(page.getByTestId('proposal-row').first()).toBeVisible();
  const unasked = page.getByTestId('proposal-not-asked');
  await expect(unasked.filter({ hasText: 'Tier preference' })).toHaveCount(0);
  await expect(unasked.filter({ hasText: 'Available dates' })).toHaveCount(0);
});

test('Markets says an organizer in no organization may not make a market yet', async ({ page }) => {
  const login = new LoginPage(page);
  await login.login(NO_ORG_USER.email, NO_ORG_USER.password);
  await login.waitForMarkets();
  await page.goto('/markets');
  await expect(page.getByTestId('markets-only-approved')).toHaveText(
    'Only approved organizations create markets.',
  );
  await expect(page.getByTestId('markets-no-market-yet')).toHaveCount(0);
});

test('a sign-in code is called a code', async ({ page }) => {
  const login = new LoginPage(page);
  await page.goto('/login');
  await login.tabOtp.click();
  // An address with no account is answered exactly as one with an account, and is never held by
  // the resend cooldown a real organizer's address is.
  await login.otpEmailInput.fill(`nobody-${Date.now()}@example.com`);
  await login.otpSubmitButton.click();
  await expect(login.otpSuccessMessage).toContainText('sign-in code');
  await expect(login.otpSuccessMessage).not.toContainText('OTP');
});
