import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { UpdateInfoDialog } from './pages/UpdateInfoDialog';
import { calendarToday } from './helpers/vendorSignIn';

const PEOPLE = {
  viewer: { email: 'e2e-table-viewer@example.com', password: 'e2epassword123' },
  editor: { email: 'e2e-table-editor@example.com', password: 'e2epassword123' },
  admin: { email: 'e2e-table-admin@example.com', password: 'e2epassword123' },
} as const;
type Role = keyof typeof PEOPLE;

const MAY = {
  viewer: { edits: false, administers: false },
  editor: { edits: true, administers: false },
  admin: { edits: true, administers: true },
} as const;

const ARTICLE: Record<Role, string> = { viewer: 'a', editor: 'an', admin: 'an' };

const markets = { draft: '', review: '', assignment: '', marketDays: '' };
const WALK_OF_SEVEN_SCREENS_MS = 180_000;
const SEEDING_A_MARKET_IN_EACH_PHASE_MS = 90_000;

test.beforeAll(async ({ request }) => {
  test.setTimeout(SEEDING_A_MARKET_IN_EACH_PHASE_MS);
  for (const person of Object.values(PEOPLE)) ensureVerifiedUser(person.email, person.password);

  ({ marketId: markets.draft } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  ));

  ({ marketId: markets.review } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  ));
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, markets.review, 'applications');
  seedApplicationWithStatus(markets.review, 'open', 'ana@thistle.test');
  seedApplicationWithStatus(markets.review, 'open', 'ben@ember.test');

  ({ marketId: markets.assignment } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  ));

  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  ({ marketId: markets.marketDays } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDates: [calendarToday(now), calendarToday(tomorrow)] },
  ));

  for (const marketId of Object.values(markets)) {
    for (const [role, person] of Object.entries(PEOPLE)) {
      await grantMarketRole(request, marketId, person, role as Role);
    }
  }
});

async function offered(page: Page, testId: string, yes: boolean): Promise<void> {
  if (yes) await expect(page.getByTestId(testId).first()).toBeVisible({ timeout: 15000 });
  else await expect(page.getByTestId(testId)).toHaveCount(0);
}

async function railOffersMoves(page: Page, yes: boolean): Promise<void> {
  await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 15000 });
  await offered(page, 'phase-rail-menu-button', yes);
}

for (const role of Object.keys(PEOPLE) as Role[]) {
  const { edits, administers } = MAY[role];

  test(`${ARTICLE[role]} ${role} is offered on every screen what the table lets them do`, async ({
    browser,
  }) => {
    test.setTimeout(WALK_OF_SEVEN_SCREENS_MS);
    const person = PEOPLE[role];
    await withUser(browser, person.email, person.password, async (page) => {
      await page.goto(marketSetupPath(markets.draft, 'setup'));
      const dates = page.getByTestId('plan-card-dates').getByRole('button').first();
      await expect(dates).toBeVisible({ timeout: 15000 });
      if (edits) await expect(dates).toBeEnabled();
      else await expect(dates).toBeDisabled();
      await railOffersMoves(page, administers);
      await expect(page.getByTestId('market-read-only')).toHaveCount(edits ? 0 : 1);

      const review = new ApplicationMonitorPage(page);
      await review.goto(markets.review);
      await review.waitForLoaded();
      await expect(review.email).toBeVisible();
      await offered(page, 'app-monitor-approve-button', edits);
      await offered(page, 'app-monitor-reject-button', edits);
      await offered(page, 'app-monitor-choose-highlights', edits);
      await railOffersMoves(page, administers);

      await page.goto(marketSetupPath(markets.assignment, 'applications'));
      await expect(page.getByTestId('applications-all')).toBeVisible({ timeout: 15000 });
      await offered(page, 'applications-publish-button', administers);

      const all = new ApplicationsAllPage(page);
      await all.goto(markets.review);
      await all.open('ana@thistle.test');
      await expect(all.drawer.getByText('Submission')).toBeVisible({ timeout: 15000 });
      await offered(page, 'vendors-detail-update-info', edits);
      if (edits) {
        const dialog = new UpdateInfoDialog(page);
        await dialog.open();
        await expect(dialog.essentialsNote).toHaveText(
          administers
            ? /the next run places them by what you save here/
            : "Only an Admin or the owner may update the answers this market's assignment or prices read.",
        );
        await dialog.cancelButton.click();
      }

      await page.goto(marketSetupPath(markets.assignment, 'settings'));
      await expect(page.getByTestId('assignment-card-priority')).toBeVisible({ timeout: 15000 });
      await offered(page, 'market-setup-assign-button', edits);
      await page.goto(marketScreenPath(markets.assignment, 'assignments'));
      await expect(page.getByTestId('tables-seat-occupied').first()).toBeVisible({
        timeout: 15000,
      });
      await offered(page, 'tables-seat-change', edits);
      await railOffersMoves(page, administers);

      await page.goto(marketScreenPath(markets.marketDays, 'attendance'));
      await expect(page.getByTestId('attendance-row').first()).toBeVisible({ timeout: 15000 });
      await offered(page, 'attendance-check-in', edits);
      await railOffersMoves(page, administers);
    });
  });
}
