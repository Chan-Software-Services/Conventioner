import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPublishedMarketWithAssignments, SEED_MARKET_DATE } from './helpers/seeds';
import { mongoEval } from './helpers/mongo';
import { TablesPage } from './pages/TablesPage';

test('the search finds a vendor by name, business or address, and a table by its label', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  mongoEval(
    `db.applications.updateOne({ market_id: ${JSON.stringify(seed.marketId)}, ` +
      `applicant_email: 'alice@example.com' }, ` +
      `{ $set: { 'form_data.business_name': 'Kiln & Co Pottery' } })`,
  );
  const tables = new TablesPage(page);
  await tables.goto(seed.marketId);
  await expect(tables.tableRows).toHaveCount(3, { timeout: 10000 });
  const search = tables.searchInput;

  for (const words of ['alice exa', 'KILN & CO', 'alice@exam']) {
    await tables.search(words);
    await expect(tables.tableRows).toHaveCount(1);
    await expect(tables.tableRows.first().getByTestId('tables-seat-occupied')).toHaveAttribute(
      'data-vendor-email',
      'alice@example.com',
    );
  }

  await tables.search('A 3');
  await expect(tables.tableRows).toHaveCount(1);
  expect(await tables.shownTableCodes()).toEqual(['A 3']);

  await tables.search('bob');
  await tables.setFilter('date', SEED_MARKET_DATE);
  await expect(page).toHaveURL(/search=bob/);
  await page.reload();
  await expect(search).toHaveValue('bob');
  await expect(tables.tableRows).toHaveCount(1);
  await expect(tables.searchChip).toHaveText(/Search: bob/);

  await tables.clearAllFilters();
  await expect(search).toHaveValue('');
  await expect(tables.tableRows).toHaveCount(3);
});
