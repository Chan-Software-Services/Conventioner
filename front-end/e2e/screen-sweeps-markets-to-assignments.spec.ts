import { test, expect } from './fixtures';
import { sweepTheScreens } from './helpers/screenSweeps';

sweepTheScreens('from the markets list to the assignments');

test.describe('Focus shows on controls only, as a grey border or the soft halo', () => {
  test('a dialog opened from the keyboard draws no ring around its window', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/markets');
    const manage = page.getByTestId('market-card-manage-button').first();
    await manage.waitFor();
    await manage.focus();
    await page.keyboard.press('Enter');
    const win = page.getByTestId('manage-market-window');
    await expect(win).toBeFocused();
    expect(await win.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    await expect(win).toHaveCSS('outline-style', 'none');
  });
});
