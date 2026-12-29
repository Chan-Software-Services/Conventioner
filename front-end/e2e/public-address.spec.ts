import { test, expect, NewMarketPage, BACKEND_URL, APP_API, TEST_USER } from './fixtures';
import { completePlan, ensureTestOrg } from './helpers/seeds';
import { decideReviewSetup } from './helpers/decideReviewSetup';
import { MarketsPage } from './pages/MarketsPage';

test.describe('A public address belongs to one market', () => {
  let orgId: string;

  test.beforeAll(async ({ request }) => {
    orgId = await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('a name that folds onto a taken address is refused in the dialog', async ({
    authenticatedPage: page,
  }) => {
    const stamp = Date.now();
    const created = await page.request.post(`${APP_API}/markets`, {
      headers: { 'Content-Type': 'application/json' },
      data: {
        name: `Café Address ${stamp}`,
        creationDate: new Date().toISOString(),
        organizationId: orgId,
      },
    });
    expect(created.ok()).toBe(true);

    await page.goto('/markets');
    await page.getByTestId('markets-create-button').click();
    const dialog = new NewMarketPage(page);
    await dialog.selectFirstOrg();
    await dialog.fillMarketName(`Cafe Address ${stamp}`);
    await dialog.choosePath('form');
    await dialog.clickSubmit();

    await expect(dialog.errorMessage).toContainText(`/cafe-address-${stamp}`);
    await expect(dialog.errorMessage).toContainText('web address');
    await expect(dialog.nameInput, 'the dialog closed on a refusal').toBeVisible();
  });

  test('past draft, Manage Market says why the name is fixed and offers no rename', async ({
    authenticatedPage: page,
  }) => {
    const name = `Address Fixed ${Date.now()}`;
    const created = await page.request.post(`${APP_API}/markets`, {
      headers: { 'Content-Type': 'application/json' },
      data: {
        name,
        creationDate: new Date().toISOString(),
        organizationId: orgId,
        setupObject: completePlan(),
        intakeMode: 'form',
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const { market_id: marketId } = (await created.json()) as { market_id: string };
    await decideReviewSetup(page.request, APP_API, marketId);
    const opened = await page.request.post(`${APP_API}/markets/${marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'applications' },
    });
    expect(opened.ok(), await opened.text()).toBe(true);

    const markets = new MarketsPage(page);
    await markets.goto();
    await markets.narrowTo(name);
    const card = markets.card(name);
    await card.getByTestId('market-card-manage-button').click();

    await expect(page.getByTestId('manage-market-rename-fixed')).toContainText(
      'already been shared',
    );
    await expect(page.getByTestId('manage-market-rename-input')).toHaveCount(0);

    const refused = await page.request.put(`${APP_API}/markets/${marketId}/name`, {
      headers: { 'Content-Type': 'application/json' },
      data: { name: `${name} renamed` },
    });
    expect(refused.status()).toBe(400);
  });
});
