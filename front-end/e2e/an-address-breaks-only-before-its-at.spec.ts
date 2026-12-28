import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { expectWholeAddress } from './helpers/addressBreaks';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { mongoEval } from './helpers/mongo';
import { chipLabel, optionLabel } from './helpers/pickerParts';
import { seedApprovedVendor } from './helpers/seedApplication';
import { SEED_MARKET_DATE } from './helpers/seeds';
import { seedTheScreens } from './helpers/seedTheScreens';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { ManageMarketPage } from './pages/ManageMarketPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { ReviewersPanel } from './pages/ReviewersPanel';
import { TablesPage } from './pages/TablesPage';
import { VendorsPage } from './pages/VendorsPage';

const SIZES = [
  { name: 'on a phone', viewport: { width: 390, height: 844 } },
  { name: 'at a desk', viewport: { width: 1440, height: 900 } },
] as const;

let dealtMarketId: string;
let dealtMarketName: string;
let reviewer: string;
let organizationName: string;

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  ({
    dealt: { marketId: dealtMarketId, marketName: dealtMarketName, reviewer },
    organization: { name: organizationName },
  } = await seedTheScreens(request, BACKEND_URL, TEST_USER.email, TEST_USER.password));
});

for (const size of SIZES) {
  test(`One by one's card keeps the reviewer's address whole, ${size.name}`, async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize(size.viewport);
    const monitor = new ApplicationMonitorPage(page);
    await monitor.goto(dealtMarketId);
    await monitor.helpOthersButton.click();
    await expect(monitor.dealtWarning).toBeVisible();

    await expectWholeAddress(monitor.dealtWarning, reviewer);
    await expectWholeAddress(monitor.reviewer, reviewer);
  });

  test(`the All view's drawer and its history keep the reviewer's address whole, ${size.name}`, async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize(size.viewport);
    const all = new ApplicationsAllPage(page);
    const drawer = new VendorsPage(page);
    const vendor = `applicant${size.viewport.width === 390 ? 0 : 1}@example.com`;
    await all.goto(dealtMarketId, 'anyone');
    await expectWholeAddress(all.reviewerOf(vendor), reviewer);
    await all.open(vendor);

    await expectWholeAddress(all.drawerDealtWarning, reviewer);
    await expectWholeAddress(all.drawerReviewer, reviewer);

    await all.drawerButton('approve').click();
    await expect(all.drawerDealtWarning).toHaveCount(0);
    await drawer.openTab('history');
    const sentence = drawer.detailHistorySentences.filter({ hasText: `dealt to ${reviewer}` });
    await expectWholeAddress(sentence, reviewer);
  });
}

test('the All view\'s giver, "Followed up by" and "is looking at this" lines break an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  const approved = 'applicant4@example.com';
  const followedUp = 'applicant9@example.com';
  const person = JSON.parse(
    mongoEval(
      `print(JSON.stringify(db.users.findOne({ email: ${JSON.stringify(reviewer)} }, { _id: 0, id: 1, email: 1 })))`,
    ),
  ) as { id: string; email: string };
  const them = JSON.stringify({ user_id: person.id, email: person.email });
  const where = (email: string) =>
    `{ market_id: ${JSON.stringify(dealtMarketId)}, applicant_email: ${JSON.stringify(email)} }`;
  mongoEval(
    `db.applications.updateOne(${where(approved)}, { $set: { verdict_by: { kind: 'person', ...${them} } } })`,
  );
  mongoEval(
    `db.applications.updateOne(${where(followedUp)}, { $set: { follow_up_owner: ${them}, ` +
      `held_by: ${them}, held_until: '2099-01-01T00:00:00+00:00' } })`,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const all = new ApplicationsAllPage(page);
  await all.goto(dealtMarketId, 'anyone');
  const holder = all.holders().filter({ hasText: reviewer });
  for (const line of [all.giverOf(approved), all.ownerOf(followedUp), holder]) {
    await expectWholeAddress(line, reviewer);
    await expectWholeAddress(line, reviewer, true);
  }

  await all.open(approved);
  for (const line of [new VendorsPage(page).detailGiver, all.drawerGiver]) {
    await expectWholeAddress(line, reviewer);
    await expectWholeAddress(line, reviewer, true);
  }
  await all.closeDrawer();
  await all.open(followedUp);
  await expectWholeAddress(all.drawerHolder, reviewer);
  await expectWholeAddress(all.drawerHolder, reviewer, true);
});

test('Manage organization\'s rows break an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (await orgs.findCard(organizationName)).getByTestId('organizations-manage-button').click();
  await expect(orgs.manageWindow).toBeVisible();

  const admin = orgs.adminEmails.filter({ hasText: reviewer });
  const member = orgs.memberEmails.first();
  for (const cell of [admin, member]) {
    await cell.evaluate((element) => (element.style.flex = 'none'));
    await expectWholeAddress(cell, (await cell.textContent())!, true);
  }
});

test('Manage market\'s rows break an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/markets?q=${encodeURIComponent(dealtMarketName)}`);
  await page.getByTestId('market-card-manage-button').click();
  const manage = new ManageMarketPage(page);
  await manage.waitForOverlay();

  const cell = manage.personEmail(reviewer);
  await cell.evaluate((element) => (element.style.flex = 'none'));
  await expectWholeAddress(cell, reviewer, true);
});

test('a chooser of a market\'s team, its rows and chips, breaks an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const monitor = new ApplicationMonitorPage(page);
  await monitor.goto(dealtMarketId);
  const reviewers = new ReviewersPanel(page);
  await reviewers.change.click();
  await reviewers.dialog.waitFor();
  await reviewers.chooser.field.click();

  const row = optionLabel(reviewers.chooser.option(reviewer));
  const chip = chipLabel(reviewers.chooser.chip(reviewer));
  for (const words of [row, chip]) {
    await expectWholeAddress(words, reviewer);
    await expectWholeAddress(words, reviewer, true);
  }
});

test('the Reviewers panel\'s line breaks an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const monitor = new ApplicationMonitorPage(page);
  await monitor.goto(dealtMarketId);
  const { line } = new ReviewersPanel(page);
  await expectWholeAddress(line, reviewer);
  await expectWholeAddress(line, reviewer, true);
});

test('"Assigned to", which offers reviewers of its own, breaks an address only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const all = new ApplicationsAllPage(page);
  await all.goto(dealtMarketId, 'anyone');
  await all.assignedTo.field.click();

  const row = optionLabel(all.assignedTo.options.filter({ hasText: reviewer }));
  await expectWholeAddress(row, reviewer);
  await expectWholeAddress(row, reviewer, true);
});

test('"Who sits here" and "Swap them with" break an address only before its "@" or a dot', async ({
  authenticatedPage: page,
  request,
}) => {
  const seated = 'e2e-seated-vendor@example.com';
  const waiting = 'e2e-waiting-vendor@example.com';
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { run: false },
  );
  seedApprovedVendor(marketId, seated, {
    dates: [SEED_MARKET_DATE],
    tiers: ['Gold'],
    fullName: 'Sam Seated',
  });
  const run = await request.post(`${BACKEND_URL}/markets/${marketId}/assignment`);
  expect(run.ok()).toBe(true);
  seedApprovedVendor(marketId, waiting, {
    dates: [SEED_MARKET_DATE],
    tiers: ['Gold'],
    fullName: 'Wren Waiting',
  });

  await page.setViewportSize({ width: 390, height: 844 });
  const tables = new TablesPage(page);
  await tables.goto(marketId);
  const words = (email: string, which: 'vendor' | 'swap-target') =>
    optionLabel(tables.pickerOption(which, email));

  await page.getByTestId('tables-seat-empty').first().click();
  await tables.openPicker('vendor');
  await expectWholeAddress(words(waiting, 'vendor'), waiting);
  await expectWholeAddress(words(waiting, 'vendor'), waiting, true);
  await tables.cancel();

  await tables.change(tables.seatOf('alice@example.com'));
  await tables.openPicker('swap-target');
  await expectWholeAddress(words(seated, 'swap-target'), seated);
  await expectWholeAddress(words(seated, 'swap-target'), seated, true);
});

test('in a line narrower than the address, each sentence breaks it only before its "@" or a dot', async ({
  authenticatedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const monitor = new ApplicationMonitorPage(page);
  await monitor.goto(dealtMarketId);
  await monitor.helpOthersButton.click();
  await expectWholeAddress(monitor.dealtWarning, reviewer, true);
  await expectWholeAddress(monitor.reviewer, reviewer, true);

  const all = new ApplicationsAllPage(page);
  const drawer = new VendorsPage(page);
  const vendor = 'applicant2@example.com';
  await all.goto(dealtMarketId, 'anyone');
  await expectWholeAddress(all.reviewerOf(vendor), reviewer, true);
  await all.open(vendor);
  await expectWholeAddress(all.drawerDealtWarning, reviewer, true);
  await expectWholeAddress(all.drawerReviewer, reviewer, true);

  await all.drawerButton('approve').click();
  await expect(all.drawerDealtWarning).toHaveCount(0);
  await drawer.openTab('history');
  const sentence = drawer.detailHistorySentences.filter({ hasText: `dealt to ${reviewer}` });
  await expectWholeAddress(sentence, reviewer, true);
});
