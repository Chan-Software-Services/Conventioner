import { test, expect, TEST_USER, BACKEND_URL, LoginPage } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { transitionMarket } from './helpers/seedPhaseMarket';
import { grantMarketRole } from './helpers/grantMarketRole';
import { plantRequests } from './helpers/seedRequests';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { RequestsPage } from './pages/RequestsPage';

/**
 * A market's requests (T874).
 *
 * A vendor's answer to "Anything else you need from us?" was read one vendor at a time: in the
 * drawer, on the review card and at the door. The Requests page, the Assignment tab's fifth, lists
 * every one, the ones still to handle first, each with the organizer's note and who handled it,
 * and marks one handled, or takes the mark back, without opening each vendor.
 */
const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const CARA = 'cara@example.com';
const DEV = 'dev@example.com';
const VENDORS = [ALICE, BOB, CARA, DEV];

const VIEWER = { email: 'e2e-requests-viewer@example.com', password: 'e2epassword123' };

let marketId: string;
let archivedId: string;
let emptyId: string;

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  ({ marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { vendors: VENDORS },
  ));
  await grantMarketRole(request, marketId, VIEWER, 'viewer');
  await plantRequests(request, BACKEND_URL, marketId, [
    { email: ALICE, request: 'An extra chair, please', note: 'Chair set aside by the door' },
    { email: BOB, request: 'Near the power, if one is free' },
    { email: CARA, request: 'Shade all afternoon', handled: true, note: 'Under the awning' },
  ]);

  // An archived market: every role reads, none writes.
  ({ marketId: archivedId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { vendors: VENDORS },
  ));
  await plantRequests(request, BACKEND_URL, archivedId, [
    { email: ALICE, request: 'An extra chair, please' },
    { email: BOB, request: 'Near the power', handled: true },
  ]);
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, archivedId, 'archived');

  // A market none of whose vendors asked for anything.
  ({ marketId: emptyId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { vendors: VENDORS },
  ));
});

test.describe('The requests page', () => {
  test('lists every request, the ones still to handle first, with the note and who handled it', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);

    // The Assignment tab's fifth page, under its tab, at its own address.
    await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/requests$`));
    await expect(page.getByTestId('market-pages-requests')).toHaveClass(/active/);
    await expect(page.getByTestId('market-bar-tab-assignment')).toHaveClass(/active/);

    // Outstanding first, then handled: two sections, each its rows.
    await expect(requests.rows).toHaveCount(3);
    await expect(requests.outstanding.getByTestId('market-requests-row')).toHaveCount(2);
    await expect(requests.handled.getByTestId('market-requests-row')).toHaveCount(1);
    const order = await requests.rows.evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-email')),
    );
    expect(order).toEqual([ALICE, BOB, CARA]);

    const alice = requests.row(ALICE);
    await expect(alice.getByTestId('market-requests-text')).toHaveText('An extra chair, please');
    await expect(alice.getByTestId('market-requests-note')).toContainText(
      'Chair set aside by the door',
    );
    await expect(alice.getByTestId('market-requests-note')).toContainText(TEST_USER.email);
    await expect(alice.getByTestId('market-requests-handled')).toHaveCount(0);
    await expect(requests.row(BOB).getByTestId('market-requests-note')).toHaveCount(0);

    // Who handled it, and when.
    const cara = requests.row(CARA);
    await expect(cara.getByTestId('market-requests-handled')).toHaveText('Handled');
    await expect(cara.getByTestId('market-requests-handled-by')).toContainText(TEST_USER.email);
    await expect(cara.getByTestId('market-requests-note')).toContainText('Under the awning');

    // A vendor who asked for nothing is not listed.
    await expect(requests.row(DEV)).toHaveCount(0);
    await expect(requests.summary).toContainText('3 requests, 2 still to handle');
  });

  test('marks a request handled and takes the mark back, each kept through a reload', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);

    await requests.markHandled(BOB).click();
    // The row moves to Handled, with who and when, and the focus follows it.
    const bob = requests.handled.locator(`[data-email="${BOB}"]`);
    await expect(bob.getByTestId('market-requests-handled')).toBeVisible();
    await expect(bob.getByTestId('market-requests-handled-by')).toContainText(TEST_USER.email);
    await expect(bob).toBeFocused();
    await expect(requests.outstanding.getByTestId('market-requests-row')).toHaveCount(1);

    await page.reload();
    await requests.rows.first().waitFor();
    await expect(requests.handled.locator(`[data-email="${BOB}"]`)).toBeVisible();

    await requests.takeBack(BOB).click();
    await expect(requests.outstanding.locator(`[data-email="${BOB}"]`)).toBeVisible();
    await expect(requests.takeBack(BOB)).toHaveCount(0);

    await page.reload();
    await requests.rows.first().waitFor();
    await expect(requests.outstanding.locator(`[data-email="${BOB}"]`)).toBeVisible();
    await expect(requests.markHandled(BOB)).toBeVisible();
  });

  test("a vendor's name opens their drawer, and a note written there is read here again", async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);

    await requests.row(BOB).getByTestId('market-requests-vendor').click();
    await expect(page.getByTestId('vendors-detail-email')).toHaveText(BOB);
    // The panel opens on its own where a vendor has a request.
    await page.getByTestId('vendors-detail-notes-note-input').fill('Plug in at the east wall');
    await page.getByTestId('vendors-detail-notes-note-save').click();
    await expect(requests.row(BOB).getByTestId('market-requests-note')).toContainText(
      'Plug in at the east wall',
    );
  });

  test('narrows by the vendor, the request or the note, in the address', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);
    await requests.search.fill('awning');
    await expect(page).toHaveURL(/search=awning/);
    await expect(requests.rows).toHaveCount(1);
    await expect(requests.row(CARA)).toBeVisible();
    await expect(requests.summary).toContainText('1 of 3 requests shown');

    await requests.search.fill('nothing of the sort');
    await expect(requests.noneShown).toHaveText('No request matches "nothing of the sort".');
  });

  test('says so, and where the answers come from, when no vendor asked for anything', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(emptyId);
    await expect(requests.empty).toContainText('No vendor has asked for anything yet');
    await expect(requests.rows).toHaveCount(0);
  });

  test('a Viewer reads the list and is offered no control', async ({ page }) => {
    const login = new LoginPage(page);
    await login.login(VIEWER.email, VIEWER.password);
    await login.waitForMarkets();

    const requests = new RequestsPage(page);
    await requests.goto(marketId);
    await expect(requests.rows).toHaveCount(3);
    await expect(requests.row(ALICE).getByTestId('market-requests-note')).toBeVisible();
    await expect(page.getByTestId('market-read-only')).toBeVisible();
    await expect(page.getByTestId('market-requests-mark-handled')).toHaveCount(0);
    await expect(page.getByTestId('market-requests-take-back')).toHaveCount(0);
  });

  test('on an archived market no role is offered a control', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(archivedId);
    await expect(requests.rows).toHaveCount(2);
    await expect(page.getByTestId('market-requests-mark-handled')).toHaveCount(0);
    await expect(page.getByTestId('market-requests-take-back')).toHaveCount(0);
  });
});

test.describe('The requests page on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("each row stacks, nothing scrolls sideways and a control is a thumb's size", async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    for (const control of [
      requests.markHandled(ALICE),
      requests.takeBack(CARA),
      requests.row(ALICE).getByTestId('market-requests-vendor'),
    ]) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('the row opens on its current page, whole, where the fifth link is past the right edge', async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);
    const link = page.getByTestId('market-pages-requests');
    await expect(link).toBeInViewport({ ratio: 1 });
    // And back on the first page, the row is at its start again with Settings whole.
    await page.getByTestId('market-pages-settings').click();
    await expect(page.getByTestId('market-pages-settings')).toBeInViewport({ ratio: 1 });
  });

  test("the keyboard brings the row's last link in whole, with room for its halo", async ({
    authenticatedPage: page,
  }) => {
    const requests = new RequestsPage(page);
    await requests.goto(marketId);
    await page.getByTestId('market-pages-payments').focus();
    await page.keyboard.press('Tab');
    const link = page.getByTestId('market-pages-requests');
    await expect(link).toBeFocused();
    const edge = await page.evaluate(() => {
      const el = document.querySelector('[data-testid=market-pages-requests]')!;
      return el.closest('.scroll-box__scroller')!.getBoundingClientRect().right;
    });
    // A halo reaches 5px past a link: the 2px ring and the 3px one.
    await expect
      .poll(async () => (await link.boundingBox())!.x + (await link.boundingBox())!.width)
      .toBeLessThanOrEqual(edge - 5);
  });
});
