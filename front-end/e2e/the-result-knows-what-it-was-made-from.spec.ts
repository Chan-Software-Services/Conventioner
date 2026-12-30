import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { ensureTestOrg } from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { marketSetupPath } from './helpers/marketScreens';

test.describe('The result knows what it was made from', () => {
  let marketId: string;

  test.beforeEach(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
  });

  test('change a rule and the result says so; run again and it is gone', async ({
    authenticatedPage: page,
  }) => {
    await page.goto(marketSetupPath(marketId, 'settings'));
    const halfTables = page.getByTestId('setup-options-max-proportion-input');
    await expect(halfTables).toBeEnabled({ timeout: 15000 });

    const current = await halfTables.inputValue();
    await halfTables.fill(current === '40' ? '30' : '40');
    await halfTables.blur();

    await page.getByTestId('market-pages-assignments').click();
    const line = page.getByTestId('assignment-out-of-date');
    await expect(line).toContainText('Your rules changed since tables were allocated', {
      timeout: 10000,
    });

    await line.getByRole('link', { name: 'Allocate tables again' }).click();
    await page.getByTestId('market-setup-assign-button').click();
    await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/assignments$`), {
      timeout: 15000,
    });
    await expect(page.getByTestId('result-strip')).toBeVisible();
    await expect(line).toHaveCount(0);
  });
});
