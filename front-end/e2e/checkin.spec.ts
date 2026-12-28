import type { Browser, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import {
  calendarToday,
  forgetSignInAttempts,
  signInOnThePage,
  vendorToken,
} from './helpers/vendorSignIn';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';
import { vendorPagePath } from './helpers/marketScreens';
import { letVendorsCheckThemselvesIn } from './helpers/selfCheckIn';

function vendorsOf(name: string) {
  const at = Date.now();
  return [`${name}-a-${at}@example.com`, `${name}-b-${at}@example.com`];
}

async function aMarketOnItsDay(
  request: Parameters<typeof seedPublishedMarketWithAssignments>[0],
  vendors: string[],
  marketDate?: string,
) {
  const seededAt = new Date();
  const onTheDay = marketDate ?? calendarToday(seededAt);
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: onTheDay, vendors },
  );
  await letVendorsCheckThemselvesIn(request, seed.marketId);
  return { ...seed, seededAt, onTheDay };
}

async function makeDoorCode(
  request: Parameters<typeof seedPublishedMarketWithAssignments>[0],
  marketId: string,
): Promise<{ code: string; path: string }> {
  const made = await request.post(`${BACKEND_URL}/markets/${marketId}/door-code`);
  expect(made.ok(), await made.text()).toBeTruthy();
  const { code, url } = (await made.json()) as { code: string; url: string };
  const at = new URL(url);
  return { code, path: `${at.pathname}${at.search}` };
}

async function checkedInAt(
  request: Parameters<typeof seedPublishedMarketWithAssignments>[0],
  marketId: string,
  vendor: string,
): Promise<string | null | undefined> {
  const roster = await request.get(`${BACKEND_URL}/markets/${marketId}/attendance`);
  const { roster: rows } = (await roster.json()) as {
    roster: { vendorEmail: string; checkedInAt: string | null }[];
  };
  return rows.find((row) => row.vendorEmail === vendor)?.checkedInAt;
}

function checkInsSentBy(page: Page): () => number {
  let sent = 0;
  page.on('request', (asked) => {
    if (asked.method() === 'POST' && new URL(asked.url()).pathname.endsWith('/vendor/check-in')) {
      sent += 1;
    }
  });
  return () => sent;
}

async function aPhone(browser: Browser, seededAt: Date) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await hideDevToolsPanel(context);
  await context.clock.setFixedTime(seededAt);
  const page = await context.newPage();
  return { context, page, vendorPage: new VendorPage(page) };
}

test.beforeEach(() => forgetSignInAttempts());

test('the organizer opens the door code, and a vendor who scans it signed out lands checked in', async ({
  authenticatedPage: ownerPage,
  browser,
  request,
}) => {
  const [vendor] = vendorsOf('scan');
  const seed = await aMarketOnItsDay(request, [vendor]);

  const attendance = new AttendanceStatusPage(ownerPage);
  await attendance.goto(seed.marketId);
  await attendance.doorCodeButton.click();
  await attendance.doorCodeMake.click();
  const url = await attendance.doorCodeQr.getAttribute('data-url');
  expect(url).toMatch(new RegExp(`${vendorPagePath(seed.marketSlug)}\\?door=[A-Z0-9]{6}$`));
  const scanned = new URL(url!);

  const phone = await aPhone(browser, seed.seededAt);
  await phone.page.goto(`${scanned.pathname}${scanned.search}`);
  await expect(phone.vendorPage.doorCodeHeld).toHaveText(
    "Sign in, and you'll be checked in for today.",
  );
  await expect.poll(() => new URL(phone.page.url()).search).toBe('');
  await signInOnThePage(phone.vendorPage, seed.marketId, vendor);

  await expect(phone.vendorPage.checkedIn).toContainText('Checked in at');
  await expect(phone.vendorPage.todayCard).toContainText('Today');
  await expect(phone.vendorPage.todayCard).toContainText(/a whole table|left half|right half/);
  await expect(phone.vendorPage.todayCard).not.toContainText('(');
  await phone.page.reload();
  await expect(phone.vendorPage.checkedIn).toBeVisible();
  await expect(phone.vendorPage.checkInNotice).toHaveCount(0);
  await phone.context.close();

  await attendance.doorCodeClose.click();
  await attendance.goto(seed.marketId);
  await expect(attendance.status(vendor)).toHaveText(/^Scanned in at \d{1,2}:\d{2}\s[AP]M$/);
});

test('a new door code ends the old one; a vendor types the new one, and undoes a mis-tap', async ({
  browser,
  request,
}) => {
  const [vendor] = vendorsOf('typed');
  const seed = await aMarketOnItsDay(request, [vendor]);
  const old = await makeDoorCode(request, seed.marketId);
  const current = await makeDoorCode(request, seed.marketId);
  expect(current.code).not.toBe(old.code);

  const phone = await aPhone(browser, seed.seededAt);
  await phone.page.goto(old.path);
  await signInOnThePage(phone.vendorPage, seed.marketId, vendor);
  await expect(phone.vendorPage.checkInError).toHaveText(
    "That isn't this market's door code. Check it, or ask at the door.",
  );
  await expect(phone.vendorPage.checkedIn).toHaveCount(0);

  const typed = `${current.code.slice(0, 3)} ${current.code.slice(3)}`.toLowerCase();
  await phone.vendorPage.checkInWith(typed);
  await expect(phone.vendorPage.checkedIn).toContainText('Checked in at');

  await phone.vendorPage.undoButton.click();
  await expect(phone.vendorPage.checkedIn).toHaveCount(0);
  await expect(phone.vendorPage.doorCodeInput).toBeVisible();
  await phone.context.close();

  const roster = await request.get(`${BACKEND_URL}/markets/${seed.marketId}/attendance`);
  const { roster: rows } = (await roster.json()) as {
    roster: { vendorEmail: string; checkedInAt: string | null }[];
  };
  expect(rows.find((row) => row.vendorEmail === vendor)?.checkedInAt).toBeNull();
});

test('a scan on a day the vendor has no table says so, and checks nothing in', async ({
  browser,
  request,
}) => {
  const [vendor] = vendorsOf('notoday');
  const seed = await aMarketOnItsDay(request, [vendor], '2099-05-01');
  const { path } = await makeDoorCode(request, seed.marketId);

  const phone = await aPhone(browser, seed.seededAt);
  await phone.page.goto(path);
  await signInOnThePage(phone.vendorPage, seed.marketId, vendor);

  await expect(phone.vendorPage.checkInNotice).toHaveText(
    'You have no table today, so you are not checked in.',
  );
  await expect(phone.vendorPage.todayCard).toHaveCount(0);
  await expect(phone.vendorPage.otherDays).toContainText('2099');
  await phone.context.close();
});

test('a code scanned before one vendor asked to sign in checks in no other vendor', async ({
  browser,
  request,
}) => {
  const [scanner, next] = vendorsOf('asked');
  const seed = await aMarketOnItsDay(request, [scanner, next]);
  const { path } = await makeDoorCode(request, seed.marketId);

  const phone = await aPhone(browser, seed.seededAt);
  const checkIns = checkInsSentBy(phone.page);
  await phone.page.goto(path);
  await expect(phone.vendorPage.doorCodeHeld).toBeVisible();
  await phone.vendorPage.requestCode(scanner);
  await phone.vendorPage.differentEmailButton.click();
  await signInOnThePage(phone.vendorPage, seed.marketId, next);

  await expect(phone.vendorPage.todayCard).toBeVisible();
  await expect(phone.vendorPage.doorCodeInput).toBeVisible();
  await expect(phone.vendorPage.checkedIn).toHaveCount(0);
  await phone.vendorPage.signOutButton.click();
  await expect(phone.vendorPage.emailInput).toBeVisible();
  await expect(phone.vendorPage.doorCodeHeld).toHaveCount(0);
  expect(checkIns()).toBe(0);
  await phone.context.close();
  expect(await checkedInAt(request, seed.marketId, next)).toBeNull();
});

test('a code held through a sign-in that ran out checks in no other vendor', async ({
  browser,
  request,
}) => {
  const [scanner, next] = vendorsOf('ranout');
  const seed = await aMarketOnItsDay(request, [scanner, next]);
  const { path } = await makeDoorCode(request, seed.marketId);

  const phone = await aPhone(browser, seed.seededAt);
  const checkIns = checkInsSentBy(phone.page);
  await phone.vendorPage.goto(seed.marketSlug);
  await signInOnThePage(phone.vendorPage, seed.marketId, scanner);
  await phone.page.route(
    '**/vendor/check-in',
    (route) => route.fulfill({ status: 401, json: { error: 'Authentication required' } }),
    { times: 1 },
  );
  await phone.page.goto(path);
  await expect(phone.vendorPage.doorCodeHeld).toBeVisible();
  expect(checkIns()).toBe(1);

  await signInOnThePage(phone.vendorPage, seed.marketId, next);
  await expect(phone.vendorPage.todayCard).toBeVisible();
  await expect(phone.vendorPage.doorCodeInput).toBeVisible();
  await expect(phone.vendorPage.checkedIn).toHaveCount(0);
  await phone.vendorPage.signOutButton.click();
  await expect(phone.vendorPage.emailInput).toBeVisible();
  await expect(phone.vendorPage.doorCodeHeld).toHaveCount(0);
  expect(checkIns()).toBe(1);
  await phone.context.close();
  expect(await checkedInAt(request, seed.marketId, next)).toBeNull();
});

test('a vendor is shown the seat stored for them, after a swap', async ({ browser, request }) => {
  const vendors = vendorsOf('swap');
  const seed = await aMarketOnItsDay(request, vendors);
  const stored = async () => {
    const res = await request.get(`${BACKEND_URL}/markets/${seed.marketId}`);
    const { market } = (await res.json()) as {
      market: { assignmentObject: { vendorAssignments: { email: string; tableCode: string }[] } };
    };
    return Object.fromEntries(
      market.assignmentObject.vendorAssignments.map((row) => [row.email, row.tableCode]),
    );
  };
  const before = await stored();
  const swapped = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/placements/swap`, {
    data: { emails: vendors, date: seed.onTheDay },
  });
  expect(swapped.ok(), await swapped.text()).toBeTruthy();
  const after = await stored();
  expect(after[vendors[0]]).toBe(before[vendors[1]]);

  const phone = await aPhone(browser, seed.seededAt);
  await phone.vendorPage.goto(seed.marketSlug);
  await signInOnThePage(phone.vendorPage, seed.marketId, vendors[0]);
  await expect(phone.vendorPage.todayCard).toContainText(after[vendors[0]]);
  await expect(phone.vendorPage.todayCard).not.toContainText(before[vendors[0]]);
  await phone.context.close();
});

test('nobody checks in at the old public check-in page, which is gone', async ({
  page,
  request,
}) => {
  const [vendor] = vendorsOf('gone');
  const seed = await aMarketOnItsDay(request, [vendor]);

  await page.goto(`/${seed.marketSlug}/check-in`);
  await expect(page.getByTestId('page-not-found')).toBeVisible();

  for (const [method, path] of [
    ['get', `/public/markets/${seed.marketSlug}/check-in`],
    ['get', `/public/markets/${seed.marketSlug}/vendors/${vendor}/assignments`],
    ['post', `/public/markets/${seed.marketSlug}/attendance/checkin`],
    ['delete', `/public/markets/${seed.marketSlug}/attendance/checkin`],
  ] as const) {
    const answer = await request[method](`${BACKEND_URL}${path}`, {
      data: { vendorEmail: vendor, date: seed.onTheDay },
    });
    expect(answer.status(), `${method} ${path}`).toBe(404);
  }

  const { code } = await makeDoorCode(request, seed.marketId);
  const signedOut = await request.post(
    `${BACKEND_URL}/public/markets/${seed.marketSlug}/vendor/check-in`,
    { data: { date: seed.onTheDay, doorCode: code } },
  );
  expect(signedOut.status()).toBe(401);
  const token = await vendorToken(request, BACKEND_URL, seed.marketSlug, seed.marketId, vendor);
  const signedIn = await request.post(
    `${BACKEND_URL}/public/markets/${seed.marketSlug}/vendor/check-in`,
    {
      data: { date: seed.onTheDay, doorCode: code },
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  expect(signedIn.ok(), await signedIn.text()).toBeTruthy();
});
