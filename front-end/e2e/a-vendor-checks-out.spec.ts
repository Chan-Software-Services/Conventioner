import type { APIRequestContext, Browser, Locator } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { calendarToday, forgetSignInAttempts, signInOnThePage } from './helpers/vendorSignIn';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';
import { PHONE_AND_DESK, inTheWindow } from './helpers/phoneWindow';
import { letVendorsCheckThemselvesIn } from './helpers/selfCheckIn';

const PHONE = PHONE_AND_DESK[0];
const onThePhone = inTheWindow(PHONE);
const TIME = String.raw`\d{1,2}:\d{2}\s[AP]M`;

async function aPhone(browser: Browser, seededAt: Date) {
  const context = await browser.newContext(PHONE.use);
  await hideDevToolsPanel(context);
  await context.clock.setFixedTime(seededAt);
  const page = await context.newPage();
  return { context, page, vendorPage: new VendorPage(page) };
}

async function makeDoorCode(request: APIRequestContext, marketId: string) {
  const made = await request.post(`${BACKEND_URL}/markets/${marketId}/door-code`);
  expect(made.ok(), await made.text()).toBeTruthy();
  const { code, url } = (await made.json()) as { code: string; url: string };
  const at = new URL(url);
  return { code, path: `${at.pathname}${at.search}` };
}

async function dayOf(request: APIRequestContext, marketId: string, vendor: string) {
  const roster = await request.get(`${BACKEND_URL}/markets/${marketId}/attendance`);
  expect(roster.ok(), await roster.text()).toBeTruthy();
  const { roster: rows } = (await roster.json()) as {
    roster: {
      vendorEmail: string;
      checkedInAt: string | null;
      checkedOutAt: string | null;
      checkedOutVia: string | null;
    }[];
  };
  return rows.find((row) => row.vendorEmail === vendor);
}

async function expectAPhonesCard(vendorPage: VendorPage, what: string) {
  await onThePhone.expectFits(vendorPage.page, what);
  const controls: Locator[] = await vendorPage.todayCard.locator('button, input').all();
  for (const control of controls) {
    const name = (await control.getAttribute('data-testid')) ?? 'a control';
    const box = await control.boundingBox();
    expect(box, `${name} is drawn, ${what}`).not.toBeNull();
    expect(box!.height, `${name} is a 44px target, ${what}`).toBeGreaterThanOrEqual(44);
    expect(box!.x + box!.width, `${name} ends inside the window, ${what}`).toBeLessThanOrEqual(
      PHONE.use.viewport.width,
    );
  }
  return controls.length;
}

test.beforeEach(() => forgetSignInAttempts());

test('a vendor checks in, then out, with the door code, and undoes the check-out', async ({
  browser,
  request,
}) => {
  const vendor = `check-out-${Date.now()}@example.com`;
  const seededAt = new Date();
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: calendarToday(seededAt), vendors: [vendor] },
  );
  await letVendorsCheckThemselvesIn(request, seed.marketId);
  const door = await makeDoorCode(request, seed.marketId);
  const typed = `${door.code.slice(0, 3)} ${door.code.slice(3)}`.toLowerCase();

  const phone = await aPhone(browser, seededAt);
  await phone.vendorPage.goto(seed.marketSlug);
  await signInOnThePage(phone.vendorPage, seed.marketId, vendor);

  expect(await expectAPhonesCard(phone.vendorPage, 'before the check-in')).toBe(2);
  await phone.vendorPage.checkInWith(typed);
  await expect(phone.vendorPage.checkedIn).toHaveText(new RegExp(`Checked in at ${TIME}$`));

  await expect(phone.vendorPage.checkOutButton).toBeDisabled();
  await expect(phone.vendorPage.undoButton).toBeVisible();
  expect(await expectAPhonesCard(phone.vendorPage, 'checked in')).toBe(3);

  await phone.page.goto(door.path);
  await expect(phone.vendorPage.checkOutCodeInput).toHaveValue(door.code);
  await expect.poll(() => new URL(phone.page.url()).search).toBe('');
  await expect(phone.vendorPage.checkedOut).toHaveCount(0);
  expect((await dayOf(request, seed.marketId, vendor))?.checkedOutAt).toBeNull();

  await phone.vendorPage.checkOutButton.tap();
  await expect(phone.vendorPage.checkedOut).toHaveText(new RegExp(`Checked out at ${TIME}$`));
  await expect(phone.vendorPage.checkedIn).toBeVisible();
  await expect(phone.vendorPage.undoButton).toHaveCount(0);
  await expect(phone.vendorPage.checkOutCodeInput).toHaveCount(0);
  expect(await expectAPhonesCard(phone.vendorPage, 'checked out')).toBe(1);
  const out = await dayOf(request, seed.marketId, vendor);
  expect(out?.checkedOutAt).toBeTruthy();
  expect(out?.checkedOutVia).toBe('door_code');

  await phone.page.reload();
  await expect(phone.vendorPage.checkedOut).toBeVisible();

  await phone.vendorPage.undoCheckOutButton.tap();
  await expect(phone.vendorPage.checkedOut).toHaveCount(0);
  await expect(phone.vendorPage.checkedIn).toBeVisible();
  await expect(phone.vendorPage.checkOutCodeInput).toHaveValue('');
  await expect(phone.vendorPage.undoButton).toBeVisible();
  const back = await dayOf(request, seed.marketId, vendor);
  expect(back?.checkedOutAt).toBeNull();
  expect(back?.checkedInAt).toBeTruthy();
  await phone.context.close();
});

test('with the switch off the page offers no check-in or check-out, and answers a scan by saying who to ask', async ({
  browser,
  request,
}) => {
  const vendor = `door-is-ours-${Date.now()}@example.com`;
  const seededAt = new Date();
  const onTheDay = calendarToday(seededAt);
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: onTheDay, vendors: [vendor] },
  );
  const door = await makeDoorCode(request, seed.marketId);

  const phone = await aPhone(browser, seededAt);
  await phone.page.goto(door.path);
  await expect(phone.vendorPage.selfCheckInOff).toHaveText(
    'Vendors are checked in and out by an organizer at this market. Ask at the door.',
  );
  await expect(phone.vendorPage.doorCodeHeld).toHaveCount(0);
  await expect.poll(() => new URL(phone.page.url()).search).toBe('');
  await onThePhone.expectFits(phone.page, 'the notice over the sign-in');

  await signInOnThePage(phone.vendorPage, seed.marketId, vendor);
  await expect(phone.vendorPage.atTheDoor).toHaveText('An organizer checks you in at the door.');
  await expect(phone.vendorPage.todayCard).toContainText('Today');
  expect(await expectAPhonesCard(phone.vendorPage, 'with the switch off')).toBe(0);
  expect((await dayOf(request, seed.marketId, vendor))?.checkedInAt).toBeNull();

  const checkedIn = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/attendance`, {
    data: { vendorEmail: vendor, date: onTheDay },
  });
  expect(checkedIn.ok(), await checkedIn.text()).toBeTruthy();
  await phone.page.reload();
  await expect(phone.vendorPage.checkedIn).toHaveText(new RegExp(`Checked in at ${TIME}$`));
  await expect(phone.vendorPage.atTheDoor).toHaveText('An organizer checks you out at the door.');
  expect(await expectAPhonesCard(phone.vendorPage, 'checked in at the door')).toBe(0);

  await letVendorsCheckThemselvesIn(request, seed.marketId);
  await phone.page.reload();
  await expect(phone.vendorPage.atTheDoor).toHaveCount(0);
  await expect(phone.vendorPage.undoButton).toBeVisible();
  await phone.vendorPage.checkOutWith(door.code);
  await expect(phone.vendorPage.checkedOut).toHaveText(new RegExp(`Checked out at ${TIME}$`));
  await phone.context.close();
});
