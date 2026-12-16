import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { grantMarketRole } from './helpers/grantMarketRole';
import { mongoEval } from './helpers/mongo';
import { transitionMarket } from './helpers/seedPhaseMarket';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { withUser } from './helpers/withUser';

/**
 * The Requests page (T874): every vendor's request on one list, the ones still waiting first, each
 * with who asked, what they asked, the organizer's note and who handled it, and a mark that is made
 * and taken back without opening the vendor. No seed script writes a request, so each test writes
 * its own, as `vendor-notes.spec.ts` does.
 */
const VIEWER = { email: 'e2e-requests-viewer@example.com', password: 'e2epassword123' };
const VENDORS = ['alice@example.com', 'bob@example.com', 'carol@example.com'];

function askFor(marketId: string, email: string, request: string): void {
  mongoEval(
    `db.applications.updateOne({market_id:${JSON.stringify(marketId)}, applicant_email:${JSON.stringify(email)}}, {$set:{"form_data.essential_request": ${JSON.stringify(request)}}})`,
  );
}

/** What the vendor's notes hold, written as the server writes them. */
function noted(marketId: string, email: string, fields: Record<string, string | null>): void {
  mongoEval(
    `db.vendor_notes.updateOne({market_id:${JSON.stringify(marketId)}, vendor_email:${JSON.stringify(email)}}, {$set:${JSON.stringify(fields)}}, {upsert:true})`,
  );
}

async function seedRequests(request: Parameters<typeof seedPublishedMarketWithAssignments>[0]) {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { vendors: VENDORS },
  );
  askFor(seed.marketId, 'alice@example.com', 'An extra chair, please');
  askFor(seed.marketId, 'bob@example.com', 'A table near an outlet');
  askFor(seed.marketId, 'carol@example.com', 'Parking near the hall');
  // Alice's is the one already handled, and Bob's has the organizer's note on it.
  noted(seed.marketId, 'alice@example.com', {
    request_handled_at: '2026-12-10T15:30:00.000+00:00',
    request_handled_by: 'door@example.com',
  });
  noted(seed.marketId, 'bob@example.com', {
    note: 'Outlet by the north wall',
    note_edited_by: TEST_USER.email,
    note_edited_at: '2026-12-09T09:15:00.000+00:00',
  });
  return seed;
}

test.describe('Requests', () => {
  test('lists every request, outstanding first, with its note and who handled it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedRequests(request);
    await page.goto(marketScreenPath(seed.marketId, 'requests'));

    const rows = page.getByTestId('market-requests-row');
    await expect(rows).toHaveCount(3, { timeout: 15000 });
    // Bob, Carol, then Alice, whose request is handled: outstanding first, each group by name.
    await expect(rows.nth(0)).toContainText('bob@example.com');
    await expect(rows.nth(1)).toContainText('carol@example.com');
    await expect(rows.nth(2)).toContainText('alice@example.com');
    await expect(rows.nth(0).getByTestId('market-requests-text')).toHaveText(
      'A table near an outlet',
    );
    await expect(rows.nth(0).getByTestId('market-requests-note')).toHaveText(
      'Outlet by the north wall',
    );
    await expect(rows.nth(1).getByTestId('market-requests-note')).toHaveCount(0);
    await expect(rows.nth(2).getByTestId('market-requests-status')).toHaveText('Handled');
    await expect(rows.nth(2).getByTestId('market-requests-handled-by')).toContainText(
      'door@example.com',
    );
    await expect(page.getByTestId('market-requests-count-outstanding')).toHaveText('2 outstanding');
    await expect(page.getByTestId('market-requests-count-handled')).toHaveText('1 handled');
    await expect(page.getByTestId('market-requests-empty')).toHaveCount(0);

    // The Assignment tab's row reaches it, and it is the page the row marks.
    await expect(page.getByTestId('market-pages-requests')).toHaveClass(/active/);
  });

  test('marks a request handled and takes the mark back, each surviving a reload', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedRequests(request);
    await page.goto(marketScreenPath(seed.marketId, 'requests'));
    const row = (email: string) =>
      page.getByTestId('market-requests-row').filter({ hasText: email });
    await expect(page.getByTestId('market-requests-row')).toHaveCount(3, { timeout: 15000 });

    await row('carol@example.com').getByTestId('market-requests-mark-handled').click();
    await expect(row('carol@example.com').getByTestId('market-requests-status')).toHaveText(
      'Handled',
    );
    await expect(row('carol@example.com').getByTestId('market-requests-handled-by')).toContainText(
      TEST_USER.email,
    );
    await expect(page.getByTestId('market-requests-count-outstanding')).toHaveText('1 outstanding');

    await page.reload();
    await expect(row('carol@example.com').getByTestId('market-requests-status')).toHaveText(
      'Handled',
      { timeout: 15000 },
    );
    // Handled ones sit below the outstanding one.
    await expect(page.getByTestId('market-requests-row').first()).toContainText('bob@example.com');

    await row('alice@example.com').getByTestId('market-requests-take-back').click();
    await expect(row('alice@example.com').getByTestId('market-requests-status')).toHaveText(
      'Outstanding',
    );
    await page.reload();
    await expect(row('alice@example.com').getByTestId('market-requests-status')).toHaveText(
      'Outstanding',
      { timeout: 15000 },
    );
    await expect(
      row('alice@example.com').getByTestId('market-requests-mark-handled'),
    ).toBeVisible();
  });

  test("a vendor's name opens their drawer", async ({ authenticatedPage: page, request }) => {
    const seed = await seedRequests(request);
    await page.goto(marketScreenPath(seed.marketId, 'requests'));
    await page
      .getByTestId('market-requests-row')
      .filter({ hasText: 'bob@example.com' })
      .getByTestId('market-requests-vendor')
      .click();
    await expect(page).toHaveURL(/vendor=bob(%40|@)example\.com/);
    await expect(page.getByTestId('vendors-detail-panel')).toContainText('bob@example.com');
  });

  test('a market whose vendors asked for nothing says so', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.goto(marketScreenPath(seed.marketId, 'requests'));
    await expect(page.getByTestId('market-requests-empty')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('market-requests-row')).toHaveCount(0);
  });

  test('an archived market lists its requests with no mark, whoever reads it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedRequests(request);
    await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'archived');
    await page.goto(marketScreenPath(seed.marketId, 'requests'));
    await expect(page.getByTestId('market-requests-row')).toHaveCount(3, { timeout: 15000 });
    await expect(page.getByTestId('market-requests-read-only')).toBeVisible();
    await expect(page.getByTestId('market-requests-mark-handled')).toHaveCount(0);
    await expect(page.getByTestId('market-requests-take-back')).toHaveCount(0);
  });

  test('a Viewer reads the list and is offered no mark', async ({ browser, request }) => {
    const seed = await seedRequests(request);
    ensureVerifiedUser(VIEWER.email, VIEWER.password);
    await grantMarketRole(request, seed.marketId, VIEWER, 'viewer');

    await withUser(browser, VIEWER.email, VIEWER.password, async (page) => {
      await page.goto(marketScreenPath(seed.marketId, 'requests'));
      await expect(page.getByTestId('market-requests-row')).toHaveCount(3, { timeout: 15000 });
      await expect(page.getByTestId('market-requests-read-only')).toBeVisible();
      await expect(page.getByTestId('market-requests-mark-handled')).toHaveCount(0);
      await expect(page.getByTestId('market-requests-take-back')).toHaveCount(0);
    });
  });
});
