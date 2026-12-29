import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { ensureTestOrg } from './helpers/seeds';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';

const at = (marketId: string, page: string) => `/markets/${marketId}/${page}`;

test.describe("The Assignment tab's pages", () => {
  test.beforeEach(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('set the rules, run, land on Assignments, return, and it runs again', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { run: false },
    );
    await page.goto(at(marketId, 'settings'));

    const pages = page.getByTestId('market-pages');
    await expect(pages).toBeVisible({ timeout: 15000 });
    await expect(pages.getByRole('link')).toHaveText([
      'Settings',
      'Assignments',
      'Vendors',
      'Payments',
    ]);
    await expect(page.getByTestId('market-pages-settings')).toHaveClass(/active/);
    await expect(page.getByRole('heading', { name: 'Assignment settings' })).toBeVisible();
    await expect(page.getByTestId('market-bar-tab-assignment')).toHaveText('Assignment');
    await expect(page.getByTestId('setup-options-max-assignments-input')).toBeVisible();

    const run = page.getByTestId('market-setup-assign-button');
    await expect(run).toHaveText('Allocate tables');
    await run.click();

    await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/assignments$`), {
      timeout: 15000,
    });
    await expect(page.getByTestId('market-pages-assignments')).toHaveClass(/active/);

    await page.getByTestId('market-pages-settings').click();
    await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/settings$`));
    await expect(run).toHaveText('Allocate tables again');
    await expect(page.getByTestId('market-setup-rerun-keeps')).toHaveText(
      'Allocates tables for everyone again.',
    );
  });

  test('the page row is only on the Assignment tab, and pinned with the frame', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    for (const where of ['settings', 'assignments', 'vendors', 'payments']) {
      await page.goto(at(marketId, where));
      await expect(page.getByTestId(`market-pages-${where}`)).toHaveClass(/active/, {
        timeout: 15000,
      });
    }
    await page.setViewportSize({ width: 1920, height: 500 });
    await page.goto(at(marketId, 'assignments'));
    await expect(page.getByTestId('market-pages')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByTestId('market-pages')).toBeInViewport({ ratio: 1 });

    for (const where of ['setup', 'form', 'applications']) {
      await page.goto(at(marketId, where));
      await expect(page.getByTestId('market-bar-title')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('market-pages')).toHaveCount(0);
    }
  });

  test("on a phone every page link is one whole line and a thumb's target", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const row = page.getByTestId('market-pages');
    const measure = () =>
      row.evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        return {
          fits: nav.scrollWidth <= nav.clientWidth,
          pageFits: document.documentElement.scrollWidth <= window.innerWidth,
          inWindow: box.left >= 0 && box.right <= window.innerWidth,
          links: Array.from(nav.querySelectorAll('a')).map((a) => ({
            height: Math.round(a.getBoundingClientRect().height),
            whole: a.scrollWidth <= a.clientWidth,
          })),
        };
      });
    const oneLineTargets = Array(4).fill({ height: 44, whole: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(at(marketId, 'assignments'));
    await expect(row).toBeVisible({ timeout: 15000 });
    expect(await measure()).toEqual({
      fits: true,
      pageFits: true,
      inWindow: true,
      links: oneLineTargets,
    });

    await page.setViewportSize({ width: 320, height: 640 });
    await expect(row).toBeVisible();
    const narrow = await measure();
    expect({ ...narrow, fits: undefined }).toEqual({
      fits: undefined,
      pageFits: true,
      inWindow: true,
      links: oneLineTargets,
    });
    await page.getByTestId('market-pages-payments').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('market-pages-payments')).toBeInViewport({ ratio: 1 });
  });
});
