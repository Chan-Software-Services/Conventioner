import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, APP_API } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { LoginPage } from './pages/LoginPage';
import { vendorPagePath } from './helpers/marketScreens';
import { letVendorsCheckThemselvesIn } from './helpers/selfCheckIn';

const VIEWER = { email: 'e2e-door-code-viewer@example.com', password: 'e2epassword123' };
const EDITOR = { email: 'e2e-door-code-editor@example.com', password: 'e2epassword123' };
const CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{3} [23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{3}$/;
const QR_14_CM_AT_96_PX_PER_INCH = 529;
const WHOLE_BUT_FOR_THE_SCROLLERS_ROUNDING = 0.9;
const OFF = "Vendors' own check-in and check-out are off. Turn them on to show the door code.";

const SIZES = [
  {
    name: 'on a phone',
    use: {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    },
  },
  { name: 'on a laptop', use: { viewport: { width: 1280, height: 800 } } },
] as const;

let marketId: string;
let marketSlug: string;
let marketName: string;

async function signIn(page: Page, person: { email: string; password: string }, width: number) {
  const login = new LoginPage(page);
  await login.login(person.email, person.password);
  await login.waitForMarkets();
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
}

async function shownCode(door: AttendanceStatusPage): Promise<string> {
  await expect(door.doorCodeValue).toHaveText(CODE);
  return (await door.doorCodeValue.innerText()).replace(' ', '');
}

const selfSwitch = (page: Page) => page.getByTestId('door-code-self-switch');
const offNote = (page: Page) => page.getByTestId('door-code-off');

async function expectTheFrameFits(page: Page, door: AttendanceStatusPage, phone: boolean) {
  const { innerWidth, innerHeight, scrollWidth, scrollHeight, clientHeight } =
    await door.doorCodeScroller.evaluate((el) => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
  expect(scrollWidth, 'nothing scrolls sideways').toBeLessThanOrEqual(innerWidth);
  expect(scrollHeight, 'nothing scrolls down').toBeLessThanOrEqual(clientHeight);
  const label = page.locator('label[for="door-code-self-switch"]');
  expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(phone ? 44 : 24);
  for (const [part, name] of [
    [label, "the switch's label"],
    [page.locator('#door-code-self-help'), "the switch's help line"],
  ] as const) {
    const box = (await part.boundingBox())!;
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(innerWidth);
    expect(box.y + box.height, name).toBeLessThanOrEqual(innerHeight);
  }
  return { innerWidth, innerHeight };
}

async function expectItFitsOff(page: Page, door: AttendanceStatusPage, phone: boolean) {
  const { innerWidth, innerHeight } = await expectTheFrameFits(page, door, phone);
  const close = (await door.doorCodeClose.boundingBox())!;
  expect(close.height).toBeGreaterThanOrEqual(phone ? 44 : 36);
  const note = (await offNote(page).boundingBox())!;
  expect(note.x).toBeGreaterThanOrEqual(0);
  expect(note.x + note.width).toBeLessThanOrEqual(innerWidth);
  expect(note.y + note.height).toBeLessThanOrEqual(innerHeight);
  const market = (await door.doorCodeMarket.boundingBox())!;
  expect(note.y, 'the sentence stands under the name').toBeGreaterThanOrEqual(
    market.y + market.height,
  );
}

async function expectItFits(page: Page, door: AttendanceStatusPage, phone: boolean) {
  const { innerWidth, innerHeight } = await expectTheFrameFits(page, door, phone);
  for (const control of [door.doorCodeClose, door.doorCodePrint, door.doorCodeNew]) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(phone ? 44 : 36);
    expect(box.x + box.width).toBeLessThanOrEqual(innerWidth);
  }
  const self = (await page.locator('#door-code-self-help').boundingBox())!;
  const name = (await door.doorCodeMarket.boundingBox())!;
  expect(name.y, 'the poster starts below the switch').toBeGreaterThanOrEqual(self.y + self.height);
  const qr = (await door.doorCodeQr.boundingBox())!;
  expect(qr.x).toBeGreaterThanOrEqual(0);
  expect(qr.x + qr.width).toBeLessThanOrEqual(innerWidth);
  expect(qr.y + qr.height).toBeLessThanOrEqual(innerHeight);
  expect(Math.min(qr.width, qr.height)).toBeGreaterThanOrEqual(phone ? 300 : 360);
  for (const [line, name] of [
    [door.doorCodeInstruction, 'the instruction'],
    [door.doorCodeValue, 'the code'],
  ] as const) {
    const lines = await line.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect(lines, `${name} is one line`).toBe(1);
  }
  const made = (await page.getByTestId('door-code-made').boundingBox())!;
  expect(made.y + made.height, 'everything is in the window').toBeLessThanOrEqual(innerHeight);
}

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  ensureVerifiedUser(EDITOR.email, EDITOR.password);
  ({ marketId, marketSlug } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  ));
  for (const [person, role] of [
    [VIEWER, 'viewer'],
    [EDITOR, 'editor'],
  ] as const) {
    await grantMarketRole(request, marketId, person, role);
  }
  const read = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  marketName = (await read.json()).market.name;
  await letVendorsCheckThemselvesIn(request, marketId);
});

test('a market nobody set shows no code until its switch is turned on, and keeps the code while off', async ({
  page,
  request,
}) => {
  const never = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, TEST_USER, 1280);
  const door = new AttendanceStatusPage(page);
  await door.goto(never.marketId);
  await expect(door.rows.first()).toBeVisible({ timeout: 15000 });

  await door.doorCodeButton.click();
  await expect(selfSwitch(page)).toHaveRole('switch');
  await expect(selfSwitch(page)).toHaveAccessibleName('Vendors check themselves in and out');
  await expect(selfSwitch(page)).toHaveAccessibleDescription(
    'While this is off, only organizers check vendors in and out, on Attendance.',
  );
  await expect(selfSwitch(page)).not.toBeChecked();
  await expect(offNote(page)).toHaveText(OFF);
  for (const gone of [door.doorCodeQr, door.doorCodeMake, door.doorCodePrint, door.doorCodeNew]) {
    await expect(gone).toHaveCount(0);
  }

  await selfSwitch(page).focus();
  await page.keyboard.press('Space');
  await expect(door.doorCodeMake).toBeVisible();
  await expect(selfSwitch(page)).toBeChecked();
  await expect(selfSwitch(page)).toBeFocused();
  await expect(offNote(page)).toHaveCount(0);
  await door.doorCodeMake.click();
  const code = await shownCode(door);
  await expect(door.doorCode).toContainText("Scan with your phone's camera to check in or out");

  await selfSwitch(page).uncheck();
  await expect(offNote(page)).toHaveText(OFF);
  for (const gone of [door.doorCodeQr, door.doorCodeValue, door.doorCodePrint, door.doorCodeNew]) {
    await expect(gone).toHaveCount(0);
  }
  await door.doorCodeClose.click();
  await door.doorCodeButton.click();
  await expect(selfSwitch(page)).not.toBeChecked();
  await expect(offNote(page)).toHaveText(OFF);

  await selfSwitch(page).check();
  expect(await shownCode(door)).toBe(code);
  await expect(door.doorCodePrint).toBeVisible();
});

test('an Editor makes the door code, reads it full screen and makes a new one', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, EDITOR, 1280);
  const door = new AttendanceStatusPage(page);
  await door.goto(marketId);
  await expect(door.rows.first()).toBeVisible({ timeout: 15000 });

  await door.doorCodeButton.click();
  await expect(door.doorCode).toBeVisible();
  await expect(door.doorCodeMarket).toHaveText(marketName);
  await expect(door.doorCodeClose).toBeFocused();
  await expect(door.doorCodeQr).toHaveCount(0);
  await expect(door.doorCodePrint).toHaveCount(0);
  await door.doorCodeMake.click();

  const first = await shownCode(door);
  await expect(door.doorCodeQr).toHaveAttribute(
    'data-url',
    new RegExp(`^https?://[^/]+${vendorPagePath(marketSlug)}\\?door=${first}$`),
  );
  await expect(door.doorCode).toContainText("Scan with your phone's camera to check in or out");
  await expect(page.getByTestId('door-code-made')).toContainText('by you');
  expect(
    await page.getByTestId('attendance-search').evaluate((el) => el.closest('[inert]') !== null),
  ).toBe(true);

  await door.doorCodeNew.click();
  await expect(door.newCodeConfirm).toContainText('Make a new door code?');
  await expect(door.newCodeConfirm).toContainText(
    'The current code and every printed poster of it stop working.',
  );
  await expect(door.newCodeCancel).toBeFocused();
  await door.newCodeCancel.click();
  await expect(door.newCodeConfirm).toBeHidden();
  expect(await shownCode(door)).toBe(first);

  await door.doorCodeNew.click();
  await door.newCodeConfirmButton.click();
  await expect(door.newCodeConfirm).toBeHidden();
  await expect(door.doorCodeValue).not.toHaveText(`${first.slice(0, 3)} ${first.slice(3)}`);
  const second = await shownCode(door);
  expect(second).not.toBe(first);
  await expect(door.doorCodeQr).toHaveAttribute(
    'data-url',
    new RegExp(`${vendorPagePath(marketSlug)}\\?door=${second}$`),
  );

  await door.doorCodeClose.click();
  await expect(door.doorCode).toHaveCount(0);
  await expect(door.doorCodeButton).toBeFocused();
  await door.doorCodeButton.click();
  expect(await shownCode(door)).toBe(second);
  await page.keyboard.press('Escape');
  await expect(door.doorCode).toHaveCount(0);
});

test('the poster prints on one page, with nothing of the app on it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, EDITOR, 1280);
  const made = await page.request.post(`${APP_API}/markets/${marketId}/door-code`);
  expect(made.ok(), await made.text()).toBeTruthy();
  const door = new AttendanceStatusPage(page);
  await door.goto(marketId);
  await door.doorCodeButton.click();
  const code = await shownCode(door);

  await page.emulateMedia({ media: 'print' });
  await expect(door.doorCodeQr).toBeVisible();
  await expect(door.doorCodeMarket).toBeVisible();
  await expect(door.doorCodeValue).toBeVisible();
  for (const hidden of [
    door.doorCodeClose,
    door.doorCodePrint,
    door.doorCodeNew,
    selfSwitch(page),
    page.locator('#door-code-self-help'),
    page.getByTestId('attendance-search'),
    page.getByTestId('phase-rail-current'),
  ]) {
    await expect(hidden).toBeHidden();
  }

  const qr = (await door.doorCodeQr.boundingBox())!;
  expect(Math.round(qr.width)).toBe(QR_14_CM_AT_96_PX_PER_INCH);
  expect(Math.round(qr.height)).toBe(QR_14_CM_AT_96_PX_PER_INCH);

  for (const format of ['Letter', 'A4']) {
    const pdf = (await page.pdf({ format })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page[^s]/g) ?? [], `one ${format} page`).toHaveLength(1);
  }
  await page.emulateMedia({ media: 'screen' });
  expect(await shownCode(door)).toBe(code);
});

test('in a short window it scrolls under a shade, and still prints whole with none', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, EDITOR, 1280);
  const made = await page.request.post(`${APP_API}/markets/${marketId}/door-code`);
  expect(made.ok(), await made.text()).toBeTruthy();
  const door = new AttendanceStatusPage(page);
  await door.goto(marketId);
  await door.doorCodeButton.click();
  await shownCode(door);
  await expect(door.doorCodeScroller, 'it fits a laptop, so it says nothing of more').toBeVisible();
  await expect(door.doorCodeShade('bottom')).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 320 });
  await expect(door.doorCodeShade('bottom')).toBeVisible();
  await expect(door.doorCodeShade('top')).toHaveCount(0);

  await expect(door.doorCodeClose).toBeInViewport({ ratio: 1 });
  const close = (await door.doorCodeClose.boundingBox())!;
  const market = (await door.doorCodeMarket.boundingBox())!;
  expect(market.y, 'the poster starts below the controls').toBeGreaterThanOrEqual(
    close.y + close.height,
  );

  await door.doorCodeScroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(door.doorCodeShade('bottom')).toHaveCount(0);
  await expect(door.doorCodeShade('top')).toBeVisible();
  await expect(door.doorCodeMade).toBeInViewport({ ratio: WHOLE_BUT_FOR_THE_SCROLLERS_ROUNDING });

  await door.doorCodeScroller.evaluate((el) =>
    el.scrollTo({ top: (el.scrollHeight - el.clientHeight) / 2 }),
  );
  await expect(door.doorCodeShade('bottom')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(door.doorCodeShade('bottom')).toBeHidden();
  await expect(door.doorCodeShade('top')).toBeHidden();
  const qr = (await door.doorCodeQr.boundingBox())!;
  expect(Math.round(qr.width)).toBe(QR_14_CM_AT_96_PX_PER_INCH);
  for (const format of ['Letter', 'A4']) {
    const pdf = (await page.pdf({ format })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page[^s]/g) ?? [], `one ${format} page`).toHaveLength(1);
  }
  await page.emulateMedia({ media: 'screen' });
});

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use(size.use);
    const width = size.use.viewport.width;
    const phone = width < 640;

    test('the door code fits the window, with its switch on and off', async ({ page }) => {
      await signIn(page, EDITOR, width);
      const made = await page.request.post(`${APP_API}/markets/${marketId}/door-code`);
      expect(made.ok(), await made.text()).toBeTruthy();
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.doorCodeButton).toBeVisible({ timeout: 15000 });
      if (phone) {
        expect((await door.doorCodeButton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await door.doorCodeButton.click();
      const code = await shownCode(door);

      await expectItFits(page, door, phone);

      await selfSwitch(page).uncheck();
      await expect(offNote(page)).toHaveText(OFF);
      await expectItFitsOff(page, door, phone);

      await selfSwitch(page).check();
      expect(await shownCode(door)).toBe(code);
      await expectItFits(page, door, phone);
    });

    test('a Viewer is offered no Door code, and is refused the code', async ({ page }) => {
      await signIn(page, VIEWER, width);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.rows.first()).toBeVisible({ timeout: 15000 });

      await expect(door.doorCodeButton).toHaveCount(0);
      for (const ask of [page.request.get, page.request.post]) {
        const res = await ask.call(page.request, `${APP_API}/markets/${marketId}/door-code`);
        expect(res.status()).toBe(403);
        expect(await res.json()).not.toHaveProperty('code');
      }
    });
  });
}
