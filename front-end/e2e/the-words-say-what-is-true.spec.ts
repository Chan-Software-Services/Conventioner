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
  await page.goto(marketSetupPath(open.marketId, 'setup'));
  await expect(page.getByTestId('plan-setup-settled')).toContainText('The setup is settled');
  await expect(page.getByTestId('plan-card-form')).toHaveCount(0);
});

test('an open market says where its applications come from', async ({
  authenticatedPage: page,
  request,
}) => {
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
  for (const phase of ['applications', 'assignment']) {
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, phase);
  }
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
  await login.otpEmailInput.fill(`nobody-${Date.now()}@example.com`);
  await login.otpSubmitButton.click();
  await expect(login.otpSuccessMessage).toContainText('sign-in code');
  await expect(login.otpSuccessMessage).not.toContainText('OTP');
});
