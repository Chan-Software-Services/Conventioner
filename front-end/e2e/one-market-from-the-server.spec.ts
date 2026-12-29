import { test, expect, BACKEND_URL, TEST_USER } from './fixtures';
import { ensureTestOrg, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import type { Page } from '@playwright/test';
import { OpenApplicationsDialog } from './pages/OpenApplicationsDialog';
import { ChoiceField } from './pages/ChoiceField';
import { saveApplicationForm } from './helpers/saveApplicationForm';

async function returnToThisTab(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test.describe('One market, from the server', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('Tables picks up a change made elsewhere when the organizer comes back to the tab', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.goto(marketScreenPath(seeded.marketId, 'assignments'));
    await expect(page.getByTestId('market-bar-title')).toContainText(seeded.marketName, {
      timeout: 15000,
    });
    await expect(page.getByTestId('phase-rail-frozen')).toHaveCount(0);

    const archived = await request.post(`${BACKEND_URL}/markets/${seeded.marketId}/transition`, {
      headers: { 'Content-Type': 'application/json' },
      data: { toPhase: 'archived' },
    });
    expect(archived.ok()).toBe(true);

    await returnToThisTab(page);

    await expect(page.getByTestId('phase-rail-frozen')).toBeVisible({ timeout: 10000 });
  });

  test('a market that does not exist reads as one this organizer cannot reach', async ({
    authenticatedPage: page,
  }) => {
    for (const screen of ['assignments', 'layout'] as const) {
      await page.goto(marketScreenPath('no-such-market', screen));

      await expect(page.getByTestId('market-arrival-missing')).toHaveText(
        /does not exist, or you do not have access to it/,
        { timeout: 15000 },
      );
      await expect(page.getByTestId('phase-rail')).toHaveCount(0);
    }
  });

  test('the form builder follows an open and a reopen', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await page.goto(marketSetupPath(seed.marketId, 'form'));
    const questions = page.getByTestId('form-step-questions');
    await questions.click();
    const addField = page.getByTestId('form-builder-add-field-button');
    const lockBanner = page.getByTestId('form-builder-lock-banner');
    await expect(addField).toBeEnabled({ timeout: 15000 });
    await expect(lockBanner).toHaveCount(0);

    await new OpenApplicationsDialog(page).openWith();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications', {
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/applications$/);
    await page.getByTestId('market-bar-tab-form').click();
    await questions.click();
    await expect(lockBanner).toContainText('once applications have opened');
    await expect(addField).toHaveCount(0);

    await page.getByTestId('phase-rail-menu-button').click();
    await page.getByTestId('phase-transition-draft').click();
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft', { timeout: 10000 });
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByTestId('market-bar-tab-form').click();
    await questions.click();
    await expect(addField).toBeEnabled();
    await expect(lockBanner).toHaveCount(0);
  });

  test("the priority rules offer the market's own questions on direct arrival", async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await saveApplicationForm(request, BACKEND_URL, seed.marketId, {
      fields: [
        {
          key: 'category',
          label: 'Category',
          type: 'select',
          required: false,
          options: ['Art', 'Food'],
          order: 0,
        },
      ],
    });

    await page.goto(marketSetupPath(seed.marketId, 'settings'));
    await page.getByTestId('priority-add-rule').click({ timeout: 15000 });

    const rule = page.getByTestId('priority-rule-row').last();
    const target = new ChoiceField(rule, 'priority-target-select');
    await expect(target.root.locator('optgroup[label="Your questions"] option')).toHaveText([
      'Category',
    ]);
  });
});
