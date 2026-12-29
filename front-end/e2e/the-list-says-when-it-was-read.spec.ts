import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { putVerdict } from './helpers/putVerdict';

const SECOND = { email: 'e2e-refresh-reviewer@example.com', password: 'e2erefreshreviewer1' };
const inToolbar = (page: import('@playwright/test').Page, testid: string) =>
  page.getByTestId('applications-toolbar').getByTestId(testid);
const THE_LIST = /\/markets\/[^/]+\/applications(\?.*)?$/;
const isTheListRead = (request: import('@playwright/test').Request) =>
  request.method() === 'GET' && ['xhr', 'fetch'].includes(request.resourceType());

async function reviewingMarket(request: import('@playwright/test').APIRequestContext) {
  ensureVerifiedUser(SECOND.email, SECOND.password);
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const nadia = seedApplicationWithStatus(marketId, 'open', 'nadia@ember.test');
  const theo = seedApplicationWithStatus(marketId, 'open', 'theo@thistle.test');
  const ines = seedApplicationWithStatus(marketId, 'open', 'ines@loom.test');
  await grantMarketRole(request, marketId, SECOND, 'editor');
  return { marketId, nadia, theo, ines };
}

test("All: a second reviewer's verdict shows on Refresh, and the ticks stay", async ({
  authenticatedPage: page,
  browser,
  request,
}) => {
  const { marketId, ines } = await reviewingMarket(request);
  const all = new ApplicationsAllPage(page);
  const updated = inToolbar(page, 'applications-updated');
  const refresh = inToolbar(page, 'applications-refresh');

  await all.goto(marketId);
  await expect(all.rows).toHaveCount(3);
  await expect(updated).toHaveText('Updated just now');
  await all.tickOf('theo@thistle.test').check();

  await withUser(browser, SECOND.email, SECOND.password, async (other) => {
    const approved = await putVerdict(other.request, APP_API, marketId, ines, {
      status: 'reviewer_approved',
    });
    expect(approved.ok(), await approved.text()).toBeTruthy();
  });
  await expect(all.statusOf('ines@loom.test')).toHaveText('Open');

  await refresh.click();
  await expect(all.statusOf('ines@loom.test')).toHaveText('Approved');
  await expect(all.giverOf('ines@loom.test')).toContainText(`Approved by ${SECOND.email}`);
  await expect(all.tickOf('theo@thistle.test')).toBeChecked();
  await expect(all.selection).toContainText('1 application selected');
  await expect(updated).toHaveText('Updated just now');

  await page.route(THE_LIST, (route) =>
    isTheListRead(route.request()) ? route.abort() : route.continue(),
  );
  await refresh.click();
  await expect(inToolbar(page, 'applications-refresh-error')).toHaveText(
    'Could not refresh. The list is as it was last read.',
  );
  await expect(all.rows).toHaveCount(3);
  await expect(all.tickOf('theo@thistle.test')).toBeChecked();
  await page.unroute(THE_LIST);
  await refresh.click();
  await expect(inToolbar(page, 'applications-refresh-error')).toHaveCount(0);
});

test("One by one: Refresh brings others' verdicts into the counts, and keeps the card", async ({
  authenticatedPage: page,
  browser,
  request,
}) => {
  const { marketId, nadia } = await reviewingMarket(request);
  const monitor = new ApplicationMonitorPage(page);

  await monitor.goto(marketId);
  await monitor.waitForLoaded();
  await expect(monitor.progress).toContainText('of 3 open');
  await expect(inToolbar(page, 'applications-updated')).toHaveText('Updated just now');
  await expect(monitor.email).toHaveText('nadia@ember.test');
  await monitor.nextCard();
  await expect(monitor.email).toHaveText('theo@thistle.test');

  await withUser(browser, SECOND.email, SECOND.password, async (other) => {
    const rejected = await putVerdict(other.request, APP_API, marketId, nadia, {
      status: 'reviewer_rejected',
    });
    expect(rejected.ok(), await rejected.text()).toBeTruthy();
  });
  await expect(monitor.progress).toContainText('of 3 open');

  await inToolbar(page, 'applications-refresh').click();
  await expect(monitor.progress).toContainText('of 2 open');
  await expect(monitor.tally).toContainText('1 reviewed · 0 approved · 1 rejected');
  await expect(monitor.email).toHaveText('theo@thistle.test');
  await expect(monitor.progress).toContainText('1 of 2 open');
});

test('Refresh recovers from a list that failed to load, in both views', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await reviewingMarket(request);
  const all = new ApplicationsAllPage(page);
  const monitor = new ApplicationMonitorPage(page);
  const refresh = inToolbar(page, 'applications-refresh');
  const failRead = () =>
    page.route(THE_LIST, (route) =>
      isTheListRead(route.request()) ? route.abort() : route.continue(),
    );

  await failRead();
  await all.goto(marketId);
  await expect(page.getByTestId('applications-read-failed')).toContainText(
    'You seem to be offline. Check the connection and try again.',
  );
  await page.unroute(THE_LIST);
  await refresh.click();
  await expect(all.rows).toHaveCount(3);
  await expect(all.selectAll).toBeVisible();
  await expect(page.getByTestId('applications-read-failed')).toHaveCount(0);

  await failRead();
  await monitor.goto(marketId);
  await expect(page.getByTestId('applications-read-failed')).toContainText(
    'You seem to be offline. Check the connection and try again.',
  );
  await expect(monitor.empty).toHaveCount(0);
  await page.unroute(THE_LIST);
  await refresh.click();
  await expect(monitor.progress).toContainText('of 3 open');
  await expect(monitor.card).toBeVisible();
  await expect(page.getByTestId('applications-read-failed')).toHaveCount(0);
  const up = ((await monitor.email.textContent()) ?? '').trim();

  await failRead();
  await refresh.click();
  await expect(inToolbar(page, 'applications-refresh-error')).toHaveText(
    'Could not refresh. The list is as it was last read.',
  );
  await expect(monitor.email).toHaveText(up);
  await page.unroute(THE_LIST);
  await refresh.click();
  await expect(inToolbar(page, 'applications-refresh-error')).toHaveCount(0);
  await expect(monitor.email).toHaveText(up);
});
