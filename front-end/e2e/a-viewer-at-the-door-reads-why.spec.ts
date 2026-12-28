import { request as apiRequest, type Locator, type Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { loginViaApi, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { LoginPage } from './pages/LoginPage';
import { calendarToday } from './helpers/vendorSignIn';

const VIEWER = { email: 'e2e-door-viewer@example.com', password: 'e2epassword123' };
const EDITOR = { email: 'e2e-door-editor@example.com', password: 'e2epassword123' };
const HERE = 'alice@example.com';
const NOT_YET = 'bob@example.com';
const OUT = 'carol@example.com';
const IN_BY_EDITOR = 'dave@example.com';
const OUT_BY_EDITOR = 'erin@example.com';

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
  { name: 'at a desk', use: { viewport: { width: 1440, height: 900 } } },
] as const;

let marketId: string;
let seededAt: Date;

async function shortOfTheRowsEnd(row: Locator, inside: Locator): Promise<number> {
  const rowBox = await row.boundingBox();
  const box = await inside.boundingBox();
  expect(rowBox, 'the row is drawn').not.toBeNull();
  expect(box, 'the box is drawn').not.toBeNull();
  const padding = await row.evaluate((el) => {
    const style = getComputedStyle(el);
    return parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth);
  });
  return Math.round(rowBox!.x + rowBox!.width - padding - (box!.x + box!.width));
}

async function expectAddressWhole(row: Locator, vendor: string): Promise<void> {
  const address = row.getByTestId('vendor-identity-email');
  await expect(address).toHaveText(vendor);
  const lines = await address.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines, `${vendor}'s address is on one line`).toBe(1);
}

async function expectLeftOf(undo: Locator, chip: Locator, what: string): Promise<void> {
  const undoBox = (await undo.boundingBox())!;
  const chipBox = (await chip.boundingBox())!;
  const gap = chipBox.x - (undoBox.x + undoBox.width);
  expect(gap, `${what} ends just before the chip`).toBeGreaterThanOrEqual(0);
  expect(gap, `${what} ends just before the chip`).toBeLessThanOrEqual(8);
  expect(
    Math.abs(undoBox.y + undoBox.height / 2 - (chipBox.y + chipBox.height / 2)),
    `${what} is on the chip's line`,
  ).toBeLessThanOrEqual(1);
  expect(undoBox.height, `${what} is as tall as the chip`).toBeGreaterThanOrEqual(chipBox.height);
}

async function signIn(page: Page, person: { email: string; password: string }, width: number) {
  await page.clock.setFixedTime(seededAt);
  const login = new LoginPage(page);
  await login.login(person.email, person.password);
  await login.waitForMarkets();
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
}

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  ensureVerifiedUser(EDITOR.email, EDITOR.password);
  seededAt = new Date();
  const onTheDay = calendarToday(seededAt);
  ({ marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: onTheDay, vendors: [HERE, NOT_YET, OUT, IN_BY_EDITOR, OUT_BY_EDITOR] },
  ));
  for (const [person, role] of [
    [VIEWER, 'viewer'],
    [EDITOR, 'editor'],
  ] as const) {
    await grantMarketRole(request, marketId, person, role);
  }
  for (const [vendorEmail, path] of [
    [HERE, 'attendance'],
    [OUT, 'attendance'],
    [OUT, 'attendance/check-out'],
  ] as const) {
    const res = await request.post(`${BACKEND_URL}/markets/${marketId}/${path}`, {
      data: { vendorEmail, date: onTheDay },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  const editor = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  await loginViaApi(editor, BACKEND_URL, EDITOR.email, EDITOR.password);
  for (const [vendorEmail, path] of [
    [IN_BY_EDITOR, 'attendance'],
    [OUT_BY_EDITOR, 'attendance'],
    [OUT_BY_EDITOR, 'attendance/check-out'],
  ] as const) {
    const res = await editor.post(`${BACKEND_URL}/markets/${marketId}/${path}`, {
      data: { vendorEmail, date: onTheDay },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  await editor.dispose();
});

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use(size.use);

    const width = size.use.viewport.width;

    test('a Viewer reads the read-only line at the door, and is offered no check-in', async ({
      page,
    }) => {
      await signIn(page, VIEWER, width);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.row(NOT_YET)).toBeVisible({ timeout: 15000 });
      await expect(door.row(HERE)).toBeVisible();
      await expect(door.status(HERE)).not.toHaveText('Not checked in');

      await expect(door.readOnly).toHaveCount(1);
      await expect(door.readOnly).toBeVisible();
      await expect(door.readOnly).toContainText('You can view this market but not change it.');
      await expect(page.getByTestId('market-tab-note')).toHaveCount(0);

      await expect(door.checkIns).toHaveCount(0);
      await expect(door.undos).toHaveCount(0);
      await expect(door.checkOuts).toHaveCount(0);
      await expect(door.checkOutUndos).toHaveCount(0);

      await expect(page.getByTestId('phase-rail-next')).toHaveText(
        'Follow who has checked in at the door.',
      );

      await expect(door.statusBy(HERE)).toHaveText(`by ${TEST_USER.email}`);
      await expect(door.statusBy(NOT_YET)).toHaveCount(0);
      for (const [vendor, end] of [
        [HERE, door.statusBy(HERE)],
        [NOT_YET, door.status(NOT_YET)],
      ] as const) {
        await expectAddressWhole(door.row(vendor), vendor);
        expect(
          await shortOfTheRowsEnd(door.row(vendor), end),
          `${vendor}'s status ends the row`,
        ).toBeLessThanOrEqual(1);
      }

      await expect(door.statusBy(OUT)).toHaveText(`by ${TEST_USER.email}`);
      await expect(door.out(OUT)).toHaveText(/^Checked out \d{1,2}:\d{2}\s[AP]M$/);
      await expect(door.outBy(OUT)).toHaveText(`by ${TEST_USER.email}`);
      await expectAddressWhole(door.row(OUT), OUT);
      expect(
        await shortOfTheRowsEnd(door.row(OUT), door.outBy(OUT)),
        'the check-out ends the row',
      ).toBeLessThanOrEqual(1);
      if (width > 640) {
        expect(
          await shortOfTheRowsEnd(door.row(OUT), door.statusBy(OUT)),
          'the status ends the row too',
        ).toBeLessThanOrEqual(1);
      }
    });

    test('an Editor is told to check vendors in, each row ends in at most one button, and each "Undo?" stands by its chip', async ({
      page,
    }) => {
      await signIn(page, EDITOR, width);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.row(NOT_YET)).toBeVisible({ timeout: 15000 });

      await expect(door.readOnly).toHaveCount(0);
      await expect(page.getByTestId('phase-rail-next')).toHaveText(
        "Print each day's roster, then check vendors in at the door.",
      );

      const checkIn = door.action(NOT_YET, 'check-in');
      const checkOut = door.action(HERE, 'check-out');
      const undo = door.action(HERE, 'undo');
      const undoCheckOut = door.action(OUT, 'undo-check-out');
      for (const [vendor, buttons] of [
        [NOT_YET, ['Check in']],
        [HERE, ['Check out']],
        [OUT, []],
      ] as const) {
        await expect(
          door.row(vendor).getByTestId(/^attendance-check-(in|out)$/),
          `${vendor}'s buttons`,
        ).toHaveText([...buttons]);
      }
      await expect(door.action(OUT, 'undo')).toHaveCount(0);

      const checkInBox = (await checkIn.boundingBox())!;
      const checkOutBox = (await checkOut.boundingBox())!;
      expect(Math.abs(checkInBox.width - checkOutBox.width), 'Check in and Check out').toBeLessThan(
        0.5,
      );

      await expect(undo).toHaveText('Undo?');
      await expect(undoCheckOut).toHaveText('Undo?');
      await expectLeftOf(undo, door.status(HERE), "the check-in's Undo?");
      await expectLeftOf(undoCheckOut, door.out(OUT), "the check-out's Undo?");

      for (const [vendor, action] of [
        [NOT_YET, checkIn],
        [HERE, checkOut],
      ] as const) {
        const row = door.row(vendor);
        await expectAddressWhole(row, vendor);
        expect(
          await shortOfTheRowsEnd(row, action),
          `${vendor}'s button ends the row`,
        ).toBeLessThanOrEqual(1);
        const status = await door.status(vendor).boundingBox();
        const button = await action.boundingBox();
        if (width > 640) expect(status!.x + status!.width).toBeLessThan(button!.x);
        else expect(status!.y).toBeGreaterThan(button!.y);
      }
      await expectAddressWhole(door.row(OUT), OUT);
      await expect(door.statusBy(NOT_YET)).toHaveCount(0);
      await expect(door.statusBy(HERE)).toHaveText(`by ${TEST_USER.email}`);
      await expect(door.statusBy(OUT)).toHaveText(`by ${TEST_USER.email}`);
      const chipEnds = await Promise.all(
        [door.status(NOT_YET), door.statusBy(HERE), door.statusBy(OUT)].map(async (end) => {
          const box = (await end.boundingBox())!;
          return Math.round(box.x + box.width);
        }),
      );
      expect(new Set(chipEnds).size, `the chips' ends ${chipEnds}`).toBe(1);
    });

    test('an organizer reads another\'s long address beside each "Undo?", inside the row', async ({
      page,
    }) => {
      await signIn(page, TEST_USER, width);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.outBy(OUT_BY_EDITOR)).toHaveText(`by ${EDITOR.email}`);
      await expect(door.statusBy(IN_BY_EDITOR)).toHaveText(`by ${EDITOR.email}`);
      for (const [vendor, parts] of [
        [
          IN_BY_EDITOR,
          [
            door.status(IN_BY_EDITOR),
            door.statusBy(IN_BY_EDITOR),
            door.action(IN_BY_EDITOR, 'undo'),
          ],
        ],
        [
          OUT_BY_EDITOR,
          [
            door.status(OUT_BY_EDITOR),
            door.statusBy(OUT_BY_EDITOR),
            door.out(OUT_BY_EDITOR),
            door.outBy(OUT_BY_EDITOR),
            door.action(OUT_BY_EDITOR, 'undo-check-out'),
          ],
        ],
      ] as const) {
        const row = door.row(vendor);
        await row.scrollIntoViewIfNeeded();
        const content = await row.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
            right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
          };
        });
        for (const part of parts) {
          const box = (await part.boundingBox())!;
          const what = `${vendor}'s ${await part.getAttribute('data-testid')}`;
          expect(box.x, `${what} starts inside the row`).toBeGreaterThanOrEqual(content.left - 0.5);
          expect(box.x + box.width, `${what} ends inside the row`).toBeLessThanOrEqual(
            content.right + 0.5,
          );
        }
        const undo = parts.at(-1)!;
        const box = (await undo.boundingBox())!;
        const atTheFoot = await undo.evaluate(
          (el, point) => el.contains(document.elementFromPoint(point.x, point.y)),
          { x: box.x + box.width / 2, y: box.y + box.height - 2 },
        );
        expect(atTheFoot, `${vendor}'s "Undo?" takes a tap at its foot`).toBe(true);
      }
    });
  });
}
