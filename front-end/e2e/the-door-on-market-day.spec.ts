import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { calendarToday, forgetSignInAttempts, vendorToken } from './helpers/vendorSignIn';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { transitionMarket } from './helpers/seedPhaseMarket';

const ON_THE_DAY = calendarToday();
const [YEAR, MONTH, DAY] = ON_THE_DAY.split('-').map(Number) as [number, number, number];
const THE_DAY_AFTER = new Date(YEAR, MONTH - 1, DAY + 1, 12);
test.describe('The door on market day', () => {
  test('Attendance lists everyone expected on the day, and who has come', async ({
    authenticatedPage: ownerPage,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { marketDate: ON_THE_DAY },
    );
    const checkedIn = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/attendance`, {
      data: { vendorEmail: 'alice@example.com', date: ON_THE_DAY },
    });
    expect(checkedIn.ok(), await checkedIn.text()).toBeTruthy();

    const attendance = new AttendanceStatusPage(ownerPage);
    await attendance.goto(seed.marketId);

    await expect(attendance.dateSelect).toHaveValue(ON_THE_DAY);
    await expect(attendance.summary).toHaveText('1 of 2 checked in');
    await expect(attendance.status('alice@example.com')).not.toHaveText('Not checked in');
    await expect(attendance.status('bob@example.com')).toHaveText('Not checked in');
    await expect(attendance.row('bob@example.com')).toContainText(/Table [A-Za-z ]+\d/);

    await attendance.show('not-checked-in');
    await expect(attendance.rows).toHaveCount(1);
    await expect(attendance.row('bob@example.com')).toBeVisible();

    await attendance.show('all');
    await expect(attendance.search).toHaveAttribute('name', 'attendance-search');
    await attendance.search.fill('alice');
    await expect(attendance.rows).toHaveCount(1);
    await expect(attendance.row('alice@example.com')).toBeVisible();
  });

  test('once the day is over, a vendor who never came is still not checked in', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { marketDate: ON_THE_DAY },
    );
    await page.clock.setFixedTime(THE_DAY_AFTER);
    const attendance = new AttendanceStatusPage(page);

    for (const when of ['running', 'archived']) {
      if (when === 'archived') {
        await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'archived');
      }
      await attendance.goto(seed.marketId);
      await expect(attendance.status('bob@example.com')).toHaveText('Not checked in');
      await expect(page.getByTestId('attendance-show-not-checked-in')).toHaveText(
        'Not checked in 2',
      );
      await expect(page.getByText(/Not yet|Did not come/)).toHaveCount(0);
    }
  });

  test('an organizer checks a vendor in at the door, and can take it back', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { marketDate: ON_THE_DAY },
    );
    const attendance = new AttendanceStatusPage(page);
    await attendance.goto(seed.marketId);
    await expect(attendance.summary).toHaveText('0 of 2 checked in');

    await attendance.checkIn('bob@example.com');
    await expect(attendance.summary).toHaveText('1 of 2 checked in');
    await expect(attendance.statusBy('bob@example.com')).toHaveText('by you');

    forgetSignInAttempts();
    const token = await vendorToken(
      request,
      BACKEND_URL,
      seed.marketSlug,
      seed.marketId,
      'bob@example.com',
    );
    const own = await request.get(
      `${BACKEND_URL}/public/markets/${seed.marketSlug}/applicant/application`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(own.ok(), await own.text()).toBeTruthy();
    expect((await own.json()).application.seats[0].checkedInAt).toBeTruthy();

    await attendance.undo('bob@example.com');
    await expect(attendance.summary).toHaveText('0 of 2 checked in');
    await expect(attendance.status('bob@example.com')).toHaveText('Not checked in');
  });

  test('the door works on a phone', async ({ authenticatedPage: page, request }) => {
    const seed = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { marketDate: ON_THE_DAY },
    );
    await page.setViewportSize({ width: 390, height: 844 });
    const attendance = new AttendanceStatusPage(page);
    await attendance.goto(seed.marketId);
    await expect(attendance.summary).toHaveText('0 of 2 checked in');

    const action = attendance.row('bob@example.com').getByRole('button', { name: /Check in/ });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport();
    const scrolls = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(scrolls, 'the page scrolls sideways on a phone').toBe(false);

    await attendance.checkIn('bob@example.com');
    await expect(attendance.summary).toHaveText('1 of 2 checked in');
  });
});
