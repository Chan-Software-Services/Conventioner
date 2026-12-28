import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, LoginPage } from './fixtures';
import { marketScreenPath } from './helpers/marketScreens';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { calendarToday, forgetSignInAttempts } from './helpers/vendorSignIn';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';

const TODAY = calendarToday();
const VENUE_WIFI = '198.51.100.7';
const MOBILE_DATA = '203.0.113.42';

async function onTheNetwork(page: Page, network: { at: string }): Promise<void> {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) =>
      route.continue({
        headers: { ...route.request().headers(), 'x-forwarded-for': network.at },
      }),
  );
}

test.beforeEach(() => forgetSignInAttempts());

test('an organizer whose phone moves to mobile data stays signed in through a check-in', async ({
  page,
  request,
}) => {
  const vendor = `network-${Date.now()}@example.com`;
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: TODAY, vendors: [vendor] },
  );
  const network = { at: VENUE_WIFI };
  await onTheNetwork(page, network);
  const login = new LoginPage(page);
  await login.goto();
  await login.signIn(TEST_USER.email, TEST_USER.password);
  await login.waitForMarkets();

  const attendance = new AttendanceStatusPage(page);
  await attendance.goto(seed.marketId);
  await expect(attendance.status(vendor)).toHaveText('Not checked in');

  network.at = MOBILE_DATA;
  await attendance.checkIn(vendor);

  await expect(attendance.statusBy(vendor)).toHaveText('by you');
  await attendance.refresh.click();
  await expect(attendance.updated).toHaveText('Updated just now');
  await expect(attendance.refreshError).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(marketScreenPath(seed.marketId, 'attendance'));

  network.at = VENUE_WIFI;
  await page.reload();
  await expect(attendance.statusBy(vendor)).toHaveText('by you');
  expect(new URL(page.url()).pathname).toBe(marketScreenPath(seed.marketId, 'attendance'));
});
