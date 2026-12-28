import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { publishResults } from './helpers/seeds';
import { TablesPage } from './pages/TablesPage';

const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const DAY = 'Friday, May 1, 2099';
const NOTHING_SENT =
  'Freeing, moving or swapping them changes what it says, and nothing is sent to them.';

test('freeing and moving a vendor after results are published say so, in the dialog and the history', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await publishResults(request, BACKEND_URL, TEST_USER.email, marketId);

  const tables = new TablesPage(page);
  await tables.goto(marketId);
  const note = tables.dialog.getByTestId('placement-dialog-results-out');

  const alice = tables.seatOf(ALICE);
  await expect(alice).toBeVisible({ timeout: 15000 });
  const alicesTable = await tables.tableCodeOf(alice);
  await tables.change(alice);
  await expect(tables.dialog).toBeVisible();
  await expect(note).toHaveText(
    `Results are published, so the vendor page of Alice Example (${ALICE}) tells them they have ${alicesTable}, a whole table on ${DAY}. ${NOTHING_SENT}`,
  );
  await tables.freeSeat();
  await expect(tables.dialog).toBeHidden();
  await expect(tables.seatOf(ALICE)).toHaveCount(0);

  const bob = tables.seatOf(BOB);
  const bobsTable = await tables.tableCodeOf(bob);
  await tables.change(bob);
  await expect(note).toHaveText(
    `Results are published, so the vendor page of Bob Example (${BOB}) tells them they have ${bobsTable}, a whole table on ${DAY}. ${NOTHING_SENT}`,
  );
  await tables.moveTo(alicesTable);
  await expect(tables.dialog).toBeHidden();
  await expect(tables.seatIn(alicesTable, BOB)).toBeVisible();

  await tables.openHistory();
  await expect(tables.historySentences.nth(0)).toContainText(
    `moved Bob Example ${BOB} from ${bobsTable} to ${alicesTable} (Full Table), after results were published: their vendor page had shown ${bobsTable}`,
  );
  await expect(tables.historySentences.nth(1)).toContainText(
    `freed ${alicesTable}, leaving Alice Example ${ALICE} with no table, after results were published: their vendor page had shown ${alicesTable}`,
  );
});
