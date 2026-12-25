import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { loginViaApi, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { grantMarketRole } from './helpers/grantMarketRole';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { marketScreenPath } from './helpers/marketScreens';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { mongoEval } from './helpers/mongo';
import { putVerdict } from './helpers/putVerdict';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { VendorsPage } from './pages/VendorsPage';

const COLLEAGUE = { email: 'unsaved-colleague@example.test', password: 'ColleaguePass123!' };
const VENDOR = 'alice@example.com';
const APPLICANT = 'nadia@ember.test';
const MINE = 'Wants the table by the window';

test.beforeAll(() => {
  ensureVerifiedUser(COLLEAGUE.email, COLLEAGUE.password);
});

async function storedNote(request: APIRequestContext, marketId: string, email: string) {
  const stored = await request.get(`${BACKEND_URL}/markets/${marketId}/vendor-notes`);
  return (await stored.json()).notes[email]?.note ?? '';
}

async function colleagueApproves(
  playwright: PlaywrightWorkerArgs['playwright'],
  marketId: string,
  applicationId: string,
) {
  const colleague = await playwright.request.newContext();
  try {
    await loginViaApi(colleague, BACKEND_URL, COLLEAGUE.email, COLLEAGUE.password);
    const decided = await putVerdict(colleague, BACKEND_URL, marketId, applicationId, {
      status: 'reviewer_approved',
    });
    expect(decided.ok(), await decided.text()).toBe(true);
  } finally {
    await colleague.dispose();
  }
}

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('Back over words not saved in the drawer asks, keeps them on "Stay" and stores them on "Save it"', async ({
    authenticatedPage: page,
    request,
    expectAccessible,
  }) => {
    const { marketId } = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const vendors = new VendorsPage(page);
    const question = page.getByTestId('unsaved-work-window');
    const stay = page.getByTestId('unsaved-work-cancel-button');
    const box = page.getByTestId('vendors-detail-notes-note-input');
    const drawerOn = (url: URL) => url.searchParams.get('vendor') === VENDOR;

    await page.goto(marketScreenPath(marketId, 'assignments'));
    await page.getByTestId('market-pages-vendors').tap();
    await vendors.vendorListItems.filter({ hasText: VENDOR }).tap();
    await expect(page).toHaveURL(drawerOn);
    await box.fill(MINE);

    await page.goBack();
    await expect(question).toContainText('is not saved');
    await expect(question).toContainText('Going on without saving drops the words you typed.');
    await expectAccessible('the question over the drawer, on a phone');
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectAccessible('the question over the drawer, on a desktop');
    await page.setViewportSize({ width: 390, height: 844 });

    await stay.tap();
    await expect(question).toHaveCount(0);
    await expect(page).toHaveURL(drawerOn);
    await expect(box).toHaveValue(MINE);

    await page.goBack();
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toHaveCount(1);
    await stay.tap();
    await expect(question).toHaveCount(0);
    await expect(page).toHaveURL(drawerOn);
    await expect(box).toHaveValue(MINE);
    expect(await storedNote(request, marketId, VENDOR)).toBe('');

    await page.goBack();
    await page.getByTestId('unsaved-work-submit-button').tap();
    await expect(vendors.detailCloseButton).toBeHidden();
    await expect(page).toHaveURL((url) => !url.searchParams.has('vendor'));
    expect(await storedNote(request, marketId, VENDOR)).toBe(MINE);
  });
});

test.describe('on One by one', () => {
  async function seedACard(request: APIRequestContext) {
    const { marketId } = await seedPhaseMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { intakeMode: 'form' },
    );
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
    const applicationId = seedApplicationWithStatus(marketId, 'open', APPLICANT);
    await grantMarketRole(request, marketId, COLLEAGUE, 'editor');
    const statusStored = () =>
      mongoEval(`db.applications.findOne({ id: ${JSON.stringify(applicationId)} }).status`);
    return { marketId, applicationId, statusStored };
  }

  test('the A key asks first, and "Save it" stores the note and the verdict', async ({
    authenticatedPage: page,
    request,
    expectAccessible,
  }) => {
    const { marketId, statusStored } = await seedACard(request);
    const question = page.getByTestId('unsaved-work-window');
    const monitor = new ApplicationMonitorPage(page);

    await monitor.goto(marketId);
    await monitor.openNotes();
    await page.getByTestId('app-monitor-notes-note-input').fill(MINE);
    await monitor.email.click();
    await page.keyboard.press('a');

    await expect(question).toContainText('is not saved');
    expect(statusStored()).toBe('open');
    await expectAccessible('the question over the card, on a desktop');
    await page.setViewportSize({ width: 390, height: 844 });
    await expectAccessible('the question over the card, on a phone');

    await page.getByTestId('unsaved-work-submit-button').click();

    await expect(question).toHaveCount(0);
    await expect.poll(statusStored).toBe('reviewer_approved');
    expect(await storedNote(request, marketId, APPLICANT)).toBe(MINE);
  });

  test('a card a colleague decided stays up over unsaved words, and its own row asks', async ({
    authenticatedPage: page,
    request,
    playwright,
  }) => {
    const { marketId, applicationId, statusStored } = await seedACard(request);
    const question = page.getByTestId('unsaved-work-window');
    const box = page.getByTestId('app-monitor-notes-note-input');
    const monitor = new ApplicationMonitorPage(page);
    const rejectInstead = monitor.changeButton('reject');

    await monitor.goto(marketId);
    await monitor.openNotes();
    await box.fill(MINE);
    await colleagueApproves(playwright, marketId, applicationId);
    await page.getByTestId('applications-refresh').click();

    await expect(page.getByTestId('app-monitor-changed')).toContainText(
      'This application changed since you opened it.',
    );
    await expect(box).toHaveValue(MINE);

    await monitor.openDecided();
    await rejectInstead.click();
    await expect(question).toContainText('is not saved');
    await page.getByTestId('unsaved-work-cancel-button').click();

    await expect(question).toHaveCount(0);
    await expect(rejectInstead).toBeFocused();
    expect(statusStored()).toBe('reviewer_approved');
  });

  test('"Sign out" over unsaved words asks, and "Save it" stores the note before signing out', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedACard(request);
    const question = page.getByTestId('unsaved-work-window');
    const monitor = new ApplicationMonitorPage(page);

    await monitor.goto(marketId);
    await monitor.openNotes();
    await page.getByTestId('app-monitor-notes-note-input').fill(MINE);
    await page.getByTestId('app-bar-account-button').click();
    await page.getByTestId('app-bar-account-sign-out').click();

    await expect(question).toContainText('is not saved');
    expect(await storedNote(request, marketId, APPLICANT)).toBe('');
    await page.getByTestId('unsaved-work-submit-button').click();

    await expect(page).toHaveURL((url) => url.pathname === '/login');
    await expect(page.getByTestId('login-email-input')).toBeVisible();
    await expect(page.getByTestId('login-note-not-saved')).toHaveCount(0);
    expect(await storedNote(request, marketId, APPLICANT)).toBe(MINE);
  });
});
