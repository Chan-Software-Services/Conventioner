import { marketSetupPath } from './helpers/marketScreens';
import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  seedPhaseMarket,
  seedFormlessPhaseMarket,
  seedApplicationWithStatus,
  seedStoredAssignment,
  type PhaseMarketSeed,
} from './helpers/seedPhaseMarket';
import { mongoEval } from './helpers/mongo';
import { OpenApplicationsDialog } from './pages/OpenApplicationsDialog';

const SCREENSHOT_DIR = 'e2e-screenshots/phase-state-machine';

async function transitionViaPage(page: Page, marketId: string, toPhase: string): Promise<void> {
  const res = await page.request.post(`${APP_API}/markets/${marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase },
  });
  if (!res.ok()) {
    const body = await res.text();
    throw new Error(`Transition to ${toPhase} failed: ${res.status()} ${body}`);
  }
}

async function loadMarket(page: Page, marketId: string): Promise<Record<string, unknown>> {
  const res = await page.request.get(`${APP_API}/markets/${encodeURIComponent(marketId)}`);
  const json = await res.json();
  return json.market as Record<string, unknown>;
}

async function setupMarketToOffers(request: APIRequestContext): Promise<PhaseMarketSeed> {
  const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);

  const appId = seedApplicationWithStatus(
    seed.marketId,
    'reviewer_approved',
    'sweep-setup@example.com',
  );

  await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase: 'applications' },
  });

  await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase: 'assignment' },
  });

  mongoEval(
    `db.applications.updateOne({id: ${JSON.stringify(appId)}}, {$set: {status: "assigned"}})`,
  );

  await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
    headers: { 'Content-Type': 'application/json' },
    data: { toPhase: 'offers' },
  });

  return seed;
}

function publishedBehindThePagesBack(marketId: string): void {
  mongoEval(
    `db.markets.updateOne({id: ${JSON.stringify(marketId)}}, [{$set: {resultsPublished: true, "assignmentObject.publishedRevision": {$ifNull: ["$assignmentObject.revision", 0]}}}])`,
  );
}

test.describe('Phase state machine - full walk', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
  });

  test('walk draft -> applications -> assignment -> offers -> market_days', async ({
    authenticatedPage: page,
  }) => {
    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('phase-rail')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft');
    await page.screenshot({ path: `${SCREENSHOT_DIR}/01-draft.png`, fullPage: true });

    await new OpenApplicationsDialog(page).openWith();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications', {
      timeout: 10000,
    });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/02-applications.png`, fullPage: true });

    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'walk-a@example.com');
    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'walk-b@example.com');
    await page.reload();

    await page.getByTestId('phase-transition-assignment').click();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Assignment', {
      timeout: 10000,
    });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05-assignment.png`, fullPage: true });

    mongoEval(
      `db.applications.updateMany({market_id: ${JSON.stringify(seed.marketId)}, status: "reviewer_approved"}, {$set: {status: "assigned"}})`,
    );

    await transitionViaPage(page, seed.marketId, 'offers');
    await page.reload();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Offers', {
      timeout: 10000,
    });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/06-offers.png`, fullPage: true });

    seedStoredAssignment(seed.marketId);
    publishedBehindThePagesBack(seed.marketId);
    await page.reload();
    await page.getByTestId('phase-transition-market_days').click();

    const publishDialog = page.getByTestId('sweep-confirm-window');
    await expect(publishDialog).toBeVisible({ timeout: 5000 });
    await expect(publishDialog).toContainText('Publish market');
    await expect(publishDialog).toContainText('you check vendors in and out on Attendance');
    await expect(publishDialog).toContainText(
      'only once you turn on "Vendors check themselves in and out"',
    );
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/06b-publish-confirmation.png`,
      fullPage: true,
    });
    await page.getByTestId('sweep-confirm-submit-button').click();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Market Days', {
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/attendance$/, { timeout: 15000 });
    await expect(page.getByTestId('attendance-summary')).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: `${SCREENSHOT_DIR}/07-market-days.png`, fullPage: true });

    await page.getByTestId('phase-rail-menu-button').click();
    await expect(page.getByTestId('phase-transition-archived')).toBeVisible();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/08-ready-to-archive.png`, fullPage: true });
  });
});

test.describe('Phase state machine - guard: assignment blocked by unreviewed apps', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
  });

  test('cannot enter assignment while applications are still open', async ({
    authenticatedPage: page,
  }) => {
    await transitionViaPage(page, seed.marketId, 'applications');

    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'guard-a@example.com');
    seedApplicationWithStatus(seed.marketId, 'open', 'guard-b@example.com');

    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications', {
      timeout: 10000,
    });

    await expect(page.getByTestId('phase-transition-assignment')).toBeDisabled();
    const next = page.getByTestId('phase-rail-next');
    await expect(next).toContainText('still open');
    await expect(next).toContainText(
      /^Applications are open on your vendor page.*Finish deciding: /,
    );
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications');

    const fix = page.getByTestId('phase-rail-fix');
    await expect(fix).toHaveText('Finish deciding');
    await fix.click();
    await expect(page).toHaveURL(/\/markets\/[^/]+\/applications$/);
    await expect(page.getByTestId('market-bar-tab-applications')).toHaveClass(/active/);
    await expect(page.getByTestId('market-bar-tab-setup')).not.toHaveClass(/active/);

    await expect(next).toContainText('still open');
    await expect(next.locator('a')).toHaveCount(0);
    await expect(fix).toHaveCount(0);

    await page.screenshot({ path: `${SCREENSHOT_DIR}/09-blocked-assignment.png`, fullPage: true });
  });
});

test.describe('Phase state machine - guard: offers blocked by leftover approved', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
  });

  test('cannot enter offers while approved applications remain', async ({
    authenticatedPage: page,
  }) => {
    await transitionViaPage(page, seed.marketId, 'applications');

    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'offer-a@example.com');
    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'offer-b@example.com');

    await transitionViaPage(page, seed.marketId, 'assignment');

    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Assignment', {
      timeout: 10000,
    });

    await page.getByTestId('phase-rail-menu-button').click();
    await expect(page.getByTestId('phase-transition-offers')).toHaveCount(0);
    const refused = await page.request.post(`${APP_API}/markets/${seed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'offers' },
    });
    expect(refused.status()).toBe(409);
    expect(await refused.text()).toContain('still approved');
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Assignment');
  });
});

test.describe('Phase state machine - sweep', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    seed = await setupMarketToOffers(request);
  });

  test('offers -> market_days sweeps assignment_sent to vendor_refused, leaves vendor_accepted alone', async ({
    authenticatedPage: page,
  }) => {
    const sentEmail = 'sweep-sent@example.com';
    const acceptedEmail = 'sweep-accepted@example.com';

    seedApplicationWithStatus(seed.marketId, 'assignment_sent', sentEmail);
    seedApplicationWithStatus(seed.marketId, 'vendor_accepted', acceptedEmail);

    function queryStatus(appEmail: string): string {
      return mongoEval(
        `db.applications.findOne({applicant_email: ${JSON.stringify(appEmail)}, market_id: ${JSON.stringify(seed.marketId)}}, {status: 1}).status`,
      );
    }

    const beforeSent = queryStatus(sentEmail);
    const beforeAccepted = queryStatus(acceptedEmail);

    await page.setContent(`
      <html><body style="font-family:monospace;font-size:16px;padding:40px;background:#fff">
        <h1>Sweep test - application states</h1>
        <h2>Before transition (offers phase)</h2>
        <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse">
          <tr><th>Email</th><th>Status</th></tr>
          <tr><td>${sentEmail}</td><td style="font-weight:bold;color:#b91c1c">${beforeSent}</td></tr>
          <tr><td>${acceptedEmail}</td><td style="font-weight:bold;color:#15803d">${beforeAccepted}</td></tr>
        </table>
      </body></html>
    `);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/11a-sweep-before.png`, fullPage: true });

    seedStoredAssignment(seed.marketId);
    publishedBehindThePagesBack(seed.marketId);
    await transitionViaPage(page, seed.marketId, 'market_days');

    const afterSent = queryStatus(sentEmail);
    const afterAccepted = queryStatus(acceptedEmail);

    expect(afterSent).toBe('vendor_refused');
    expect(afterAccepted).toBe('vendor_accepted');

    await page.setContent(`
      <html><body style="font-family:monospace;font-size:16px;padding:40px;background:#fff">
        <h1>Sweep test - application states</h1>
        <h2>After transition to market_days</h2>
        <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse">
          <tr><th>Email</th><th>Status</th><th>Expected?</th></tr>
          <tr>
            <td>${sentEmail}</td>
            <td style="font-weight:bold;color:${afterSent === 'vendor_refused' ? '#15803d' : '#b91c1c'}">${afterSent}</td>
            <td>vendor_refused</td>
          </tr>
          <tr>
            <td>${acceptedEmail}</td>
            <td style="font-weight:bold;color:${afterAccepted === 'vendor_accepted' ? '#15803d' : '#b91c1c'}">${afterAccepted}</td>
            <td>vendor_accepted</td>
          </tr>
        </table>
        <p style="margin-top:20px">
          assignment_sent ${afterSent === 'vendor_refused' ? 'was' : 'was NOT'} swept to vendor_refused.
          vendor_accepted ${afterAccepted === 'vendor_accepted' ? 'was' : 'was NOT'} left untouched.
        </p>
      </body></html>
    `);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/11b-sweep-after.png`, fullPage: true });

    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Market Days', {
      timeout: 10000,
    });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/11c-market-days-after-sweep.png`,
      fullPage: true,
    });
  });
});

test.describe('Phase state machine - archive confirmation', () => {
  let seed: PhaseMarketSeed;

  test.beforeAll(async ({ request }) => {
    seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
  });

  test('archive shows confirmation, cancel preserves phase, confirm archives', async ({
    authenticatedPage: page,
  }) => {
    await transitionViaPage(page, seed.marketId, 'applications');

    const marketBody = await loadMarket(page, seed.marketId);

    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications', {
      timeout: 10000,
    });

    await page.getByTestId('phase-rail-menu-button').click();
    const archiveBtn = page.getByTestId('phase-transition-archived');
    await expect(archiveBtn).toBeVisible();
    await archiveBtn.click();

    const dialog = page.getByTestId('archive-confirm-window');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog).toContainText('Archive this market?');

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/12-archive-confirmation.png`,
      fullPage: true,
    });

    await page.getByTestId('archive-confirm-cancel-button').click();
    await expect(dialog).not.toBeVisible({ timeout: 3000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications');

    await page.getByTestId('phase-rail-menu-button').click();
    await archiveBtn.click();
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await page.getByTestId('archive-confirm-submit-button').click();
    await expect(dialog).not.toBeVisible({ timeout: 3000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Archived', {
      timeout: 10000,
    });
    await expect(page.getByTestId('phase-rail-frozen')).toBeVisible();

    await page.screenshot({ path: `${SCREENSHOT_DIR}/13-archived.png`, fullPage: true });
  });
});

test.describe('Phase state machine - guard: a form of essential questions alone', () => {
  test('a market with no custom fields but a date on the plan opens applications', async ({
    request,
    authenticatedPage: page,
  }) => {
    const seed = await seedFormlessPhaseMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      true,
      { intakeMode: 'form' },
    );

    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft', {
      timeout: 10000,
    });

    await new OpenApplicationsDialog(page).openWith();

    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications', {
      timeout: 10000,
    });
    await expect(page.getByTestId('phase-rail-blockers')).toBeHidden();

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/11-essential-only-form-opens.png`,
      fullPage: true,
    });
  });

  test('a market whose plan offers nothing is blocked, and told to add dates', async ({
    request,
    authenticatedPage: page,
  }) => {
    const seed = await seedFormlessPhaseMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      false,
      { intakeMode: 'form' },
    );

    const marketBody = await loadMarket(page, seed.marketId);
    await page.goto(marketSetupPath(String(marketBody.id)));
    await expect(page.getByTestId('market-setup-view')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('phase-transition-applications')).toBeDisabled();
    const next = page.getByTestId('phase-rail-next');
    await expect(next).toContainText('To open applications: This market has no market dates.');
    await expect(next.locator('a')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft');

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/12-empty-plan-blocked.png`,
      fullPage: true,
    });
  });
});

test.describe('The applications surface says where the market stands', () => {
  test('an organizer can tell them apart by reading, and is offered no import', async ({
    authenticatedPage: page,
    request,
  }) => {
    const conditionOf = async (marketId: string, pageSays = true) => {
      await page.goto(marketSetupPath(marketId, 'applications'));
      const rail = page.getByTestId('phase-rail-next');
      await expect(rail).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);
      const line = page.getByTestId('market-setup-applications-condition');
      if (!pageSays) {
        await expect(line).toHaveCount(0);
        return (await rail.innerText()).trim();
      }
      await expect(line).toBeVisible();
      return `${(await rail.innerText()).trim()} / ${(await line.innerText()).trim()}`;
    };

    const form = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await transitionViaPage(page, form.marketId, 'applications');
    const taking = await conditionOf(form.marketId);

    const stopped = await page.request.post(
      `${APP_API}/markets/${form.marketId}/applications-stopped`,
      { data: { stopped: true } },
    );
    expect(stopped.ok(), await stopped.text()).toBeTruthy();
    const notTaking = await conditionOf(form.marketId);

    const csv = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    seedApplicationWithStatus(csv.marketId, 'open', 'imported@example.com');
    await transitionViaPage(page, csv.marketId, 'applications');
    const imported = await conditionOf(csv.marketId, false);
    expect(imported).toContain('Every imported response is here.');

    expect(
      new Set([taking, notTaking, imported]).size,
      `"${taking}" / "${notTaking}" / "${imported}"`,
    ).toBe(3);
  });
});

test.describe('Where the workspace opens', () => {
  test('a draft opens on the plan, and a market past draft does not', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });

    await page.goto(`/markets/${seed.marketId}`);
    await expect(page).toHaveURL(/\/setup$/, { timeout: 15000 });
    await expect(page.getByTestId('market-bar-tab-setup')).toHaveClass(/active/);

    const opened = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'applications' },
    });
    expect(opened.ok()).toBe(true);
    await page.goto(`/markets/${seed.marketId}`);
    await expect(page).toHaveURL(/\/applications$/, { timeout: 15000 });
    await expect(page.getByTestId('market-bar-tab-applications')).toHaveClass(/active/);
    await expect(page.getByTestId('market-bar-tab-setup')).not.toHaveClass(/active/);
  });
});
