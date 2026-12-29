import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { expectWholeAddress } from './helpers/addressBreaks';
import {
  detectLayout,
  gates,
  minTargetAt,
  SPACE_SCALE,
  TYPE_SCALE,
} from './helpers/layoutDetectors';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { settle } from './helpers/settle';
import { calendarToday } from './helpers/vendorSignIn';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';

/**
 * The door on whichever device stands at the entrance (T318): a phone in the organizer's hand, a
 * tablet on the table, a laptop at the desk.
 *
 * At each, an organizer checks a vendor in and out and undoes each, reads when the roster was read
 * and reads it again, sees Print roster, and reads a vendor here at
 * another table than the one they hold and one here with no table at all, with nothing scrolling
 * sideways, every target a thumb's 44px on the phone, and no address broken mid-word.
 *
 * 768 is no width the app lays out for by name: Attendance fits a phone, so a tablet takes the phone
 * rules or the desk's. Its row takes the phone's: the desk's four columns, at 768, left the vendor a
 * third of the row, and their address broke inside its domain.
 */
const TODAY = calendarToday();
const at = Date.now();
/** Checked in and undone in the walk. */
const COMES = `door-comes-${at}@example.com`;
/** Checked in, then moved to the seat freed below: here, at another table. */
const MOVED = `door-moved-${at}@example.com`;
/** Checked in, then freed: here, with no table. */
const FREED = `door-freed-${at}@example.com`;
/** Never comes. */
const WAITING = `door-waiting-${at}@example.com`;

/** Each window, and the row layout the door gives it: a phone's (stacked) or a desk's (columns). */
const THREE_WINDOWS = [
  { ...PHONE_AND_DESK[0], inColumns: false },
  {
    name: 'on a tablet',
    phone: false,
    use: {
      viewport: { width: 768, height: 1024 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    },
    inColumns: false,
  },
  { ...PHONE_AND_DESK[1], inColumns: true },
] as const;

type Seat = { vendorEmail: string; tableCode: string | null; tableChoice: string | null };

async function seatsOf(request: APIRequestContext, marketId: string): Promise<Seat[]> {
  const res = await request.get(`${BACKEND_URL}/markets/${marketId}/attendance`);
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { roster: Seat[] }).roster;
}

async function ok(response: Promise<{ ok(): boolean; text(): Promise<string> }>, what: string) {
  const res = await response;
  expect(res.ok(), `${what}: ${await res.text()}`).toBeTruthy();
}

/**
 * A market on its day, today, with one vendor here at another table than theirs and one here with
 * no table: each checked in at the door, then moved or freed with "anyway", as an organizer would.
 */
async function seedTheDoor(
  request: APIRequestContext,
  // A long table code, so the moved vendor's line after their chip, "by you, at table" it, is
  // long on a phone (T501).
  sectionName = 'North Gallery Annex',
): Promise<{ marketId: string; movedFrom: string }> {
  const { marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    {
      marketDate: TODAY,
      intakeMode: 'form',
      vendors: [COMES, MOVED, FREED, WAITING],
      namePrefix: 'E2E Door Widths',
      sectionName,
    },
  );
  const attendance = `${BACKEND_URL}/markets/${marketId}/attendance`;
  for (const vendorEmail of [MOVED, FREED]) {
    await ok(request.post(attendance, { data: { vendorEmail, date: TODAY } }), 'check in');
  }
  const seats = await seatsOf(request, marketId);
  const seatOf = (email: string) => seats.find((row) => row.vendorEmail === email)!;
  const freedSeat = seatOf(FREED);
  const placements = `${BACKEND_URL}/markets/${marketId}/placements`;
  await ok(
    request.delete(placements, { data: { email: FREED, date: TODAY, whileHere: true } }),
    'free anyway',
  );
  await ok(
    request.put(placements, {
      data: {
        email: MOVED,
        date: TODAY,
        tableCode: freedSeat.tableCode,
        tableChoice: freedSeat.tableChoice,
        whileHere: true,
      },
    }),
    'move anyway',
  );
  return { marketId, movedFrom: seatOf(MOVED).tableCode! };
}

/** The layout sweep's gating findings on the page as it stands: none, the phone's 44px included. */
async function expectNoLayoutFault(page: Page, what: string): Promise<void> {
  const width = page.viewportSize()!.width;
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(width),
  });
  expect(
    findings.filter((finding) => gates(finding, width)),
    what,
  ).toEqual([]);
}

/**
 * A row scrolled to the window's middle, so the whole of it is in view: brought only as far as its
 * edge, it rested a fraction of a pixel past the window's foot.
 */
const toTheMiddle = (row: Locator) =>
  row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));

/** Whether a row's table stands in a column left of its vendor, as at a desk, not stacked under them. */
async function tableIsBesideTheVendor(page: Page, email: string): Promise<boolean> {
  const door = new AttendanceStatusPage(page);
  const table = (await door.table(email).boundingBox())!;
  const vendor = (await door.vendor(email).boundingBox())!;
  return table.x + table.width <= vendor.x;
}

for (const size of THREE_WINDOWS) {
  test.describe(size.name, () => {
    test.use(size.use);
    const { expectFits, expectInside, press } = inTheWindow(size);

    test('checks a vendor in and out, reads the roster again, and says where each vendor stands', async ({
      authenticatedPage: page,
      request,
    }) => {
      const { marketId, movedFrom } = await seedTheDoor(request);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.rows).toHaveCount(4);

      // Where each stands: three seats today, and the vendor freed while here under them.
      await expect(door.status(MOVED)).toHaveText(/^Checked in \d{1,2}:\d{2}\s[AP]M$/);
      await expect(door.statusBy(MOVED)).toHaveText(
        new RegExp(`^by you, at\\stable\\s${movedFrom.replaceAll(' ', '\\s')}$`),
      );
      await expect(door.status(MOVED)).toHaveClass(/chip--attention/);
      await expect(door.unseatedHeading).toHaveText('Checked in, with no table on this date (1)');
      await expect(
        page.getByTestId('attendance-list-unseated').getByTestId('attendance-row'),
      ).toHaveCount(1);
      await expect(door.table(FREED)).toHaveText('No table');
      await expect(door.status(FREED)).toHaveClass(/chip--attention/);
      await expect(door.row(FREED).getByTestId('attendance-undo')).toBeVisible();
      await expect(door.summary).toHaveText('1 of 3 checked in');

      // When the roster was read, and Refresh reads it again.
      await expect(door.updated).toHaveText('Updated just now');
      const reread = page.waitForResponse(
        (res) =>
          res.request().method() === 'GET' && res.url().endsWith(`/markets/${marketId}/attendance`),
      );
      await press(door.refresh);
      expect((await reread).ok()).toBeTruthy();
      await expect(door.updated).toHaveText('Updated just now');
      await expect(door.refreshError).toHaveCount(0);

      // Print roster beside the door code, and no note asking for paper (T466).
      await expect(page.getByText('a printed roster still works')).toHaveCount(0);
      await expect(door.print).toHaveText('Print roster');
      for (const [control, what] of [
        [door.dateSelect, 'the date'],
        [door.print, 'Print roster'],
        [door.doorCodeButton, 'Door code'],
        [door.refresh, 'Refresh'],
      ] as const) {
        await expectInside(control, what);
      }

      // The page as it is, and every row in the window, its address whole.
      await expectFits(page, 'the door');
      await expectNoLayoutFault(page, 'the door');
      for (const email of [COMES, MOVED, FREED, WAITING]) {
        await toTheMiddle(door.row(email));
        await expectInside(door.row(email), `${email}'s row`);
        await expectWholeAddress(door.vendor(email), email);
      }
      // The phone's rows or the desk's: a tablet's row is too narrow for the desk's four columns.
      expect(await tableIsBesideTheVendor(page, COMES), 'the row layout').toBe(size.inColumns);

      // A check-in and its undo, the row saying each.
      await toTheMiddle(door.row(COMES));
      await press(door.row(COMES).getByTestId('attendance-check-in'));
      await expect(door.status(COMES)).toHaveText(/^Checked in \d{1,2}:\d{2}\s[AP]M$/);
      await expect(door.statusBy(COMES)).toHaveText('by you');
      await expect(door.status(COMES)).toHaveClass(/chip--positive/);
      await expect(door.summary).toHaveText('2 of 3 checked in');
      await expectInside(door.row(COMES), 'the row checked in');
      await expectFits(page, 'the door, a vendor checked in');
      await expectNoLayoutFault(page, 'the door, a vendor checked in');

      // A check-out and its undo: the row checked out has no button, and its one "Undo?", a thumb's
      // 44px on the phone like every target, by when they left.
      await press(door.action(COMES, 'check-out'));
      await expect(door.out(COMES)).toHaveText(/^Checked out \d{1,2}:\d{2}\s[AP]M$/);
      await expect(door.outBy(COMES)).toHaveText('by you');
      await expect(door.row(COMES).getByTestId(/^attendance-check-(in|out)$/)).toHaveCount(0);
      await expect(door.action(COMES, 'undo')).toHaveCount(0);
      await expectInside(door.row(COMES), 'the row checked out');
      await expectFits(page, 'the door, a vendor checked out');
      await expectNoLayoutFault(page, 'the door, a vendor checked out');
      await press(door.action(COMES, 'undo-check-out'));
      await expect(door.out(COMES)).toHaveCount(0);
      await expect(door.action(COMES, 'check-out')).toBeEnabled();

      await press(door.row(COMES).getByTestId('attendance-undo'));
      await expect(door.status(COMES)).toHaveText('Not checked in');
      await expect(door.row(COMES).getByTestId('attendance-check-in')).toBeEnabled();
      await expect(door.summary).toHaveText('1 of 3 checked in');
      await expectInside(door.row(COMES), 'the row undone');
      await expectFits(page, 'the door, the check-in undone');
    });
  });
}

/**
 * Each part named, by its test id, inside the row's content box, its border and padding taken off:
 * the parts' heights, by name.
 */
async function expectInsideTheRow(
  row: Locator,
  parts: Record<string, string>,
  what: string,
): Promise<Record<string, number>> {
  const boxes = await row.evaluate((el, testids) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      row: {
        left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
        right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
      },
      parts: Object.fromEntries(
        Object.entries(testids).map(([part, testid]) => {
          const rect = el.querySelector(`[data-testid="${testid}"]`)!.getBoundingClientRect();
          return [part, { left: rect.left, right: rect.right, height: rect.height }];
        }),
      ),
    };
  }, parts);
  for (const [part, edges] of Object.entries(boxes.parts)) {
    expect(edges.left, `${what}, the ${part} starts inside the row`).toBeGreaterThanOrEqual(
      boxes.row.left - 0.5,
    );
    expect(edges.right, `${what}, the ${part} ends inside the row`).toBeLessThanOrEqual(
      boxes.row.right + 0.5,
    );
  }
  return Object.fromEntries(Object.entries(boxes.parts).map(([part, e]) => [part, e.height]));
}

/**
 * The moved vendor's status at any time of day (T501): its time is the check-in's, so a time whose
 * digits are wider ("10:00 AM") or narrower ("1:11 PM") makes a wider or narrower pill. Each time
 * is served for the check-in in turn, made by the signed-in owner ("by you") and by an organizer
 * with a long address, so the outcome is the same at whatever minute the spec runs: the pill, its
 * "Undo?" and the line after it, "by <who>, at table <code>", stay inside the row's content box on
 * the narrowest phone, on 390 and at a desk, the table's run on one line. Then a check-out at that
 * time, made by whoever made the check-in (the owner, then the organizer with a long address), is
 * served too, and the departure pill, its "Undo?" and the line after it, "by <who>", stay inside
 * the row as well.
 *
 * The pill held "at table <code>" until T501's review: on a phone it left the row at about one
 * minute in ten at 390, and at every minute at 320.
 */
const TIMES_OF_DAY = [
  [13, 11],
  [11, 55],
  [10, 0],
  [12, 58],
] as const;

/** An organizer whose address is long, as served for the check-in and the check-out: no account is needed for it. */
const LONG_ORGANIZER = 'e2e-the-door-organizer-of-long@example.com';

type ServedArrival = {
  checkedInAt: string;
  checkedInBy: string;
  checkedOutAt?: string;
  checkedOutBy?: string;
};

/** The roster as read, with what `served` answers laid over the moved vendor's row. */
async function serveTheMovedVendor(
  page: Page,
  marketId: string,
  served: () => ServedArrival | null,
): Promise<void> {
  await page.route(
    (url) => url.pathname.endsWith(`/markets/${marketId}/attendance`),
    async (route) => {
      const arrival = served();
      if (route.request().method() !== 'GET' || !arrival) return route.fallback();
      const response = await route.fetch();
      if (!response.headers()['content-type']?.includes('application/json')) {
        return route.fulfill({ response });
      }
      const body = (await response.json()) as { roster: { vendorEmail: string }[] };
      for (const row of body.roster) {
        if (row.vendorEmail === MOVED) Object.assign(row, arrival);
      }
      await route.fulfill({ response, json: body });
    },
  );
}

const STATUS_WINDOWS = [
  {
    width: 320,
    phone: true,
    use: {
      viewport: { width: 320, height: 700 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    },
  },
  {
    width: 390,
    phone: true,
    use: {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    },
  },
  // A narrow desk: the row takes the desk's four columns, and a long line after the chip once took
  // the vendor's column until their name broke inside a word (T501).
  { width: 1200, phone: false, use: { viewport: { width: 1200, height: 900 } } },
  { width: 1440, phone: false, use: { viewport: { width: 1440, height: 900 } } },
] as const;

for (const size of STATUS_WINDOWS) {
  test.describe(`${size.phone ? 'a phone' : 'a desk'} ${size.width} wide`, () => {
    test.use(size.use);
    const { expectFits, press } = inTheWindow(size);

    test("keeps a vendor's status at another table, and their departure, inside their row, at any time of day", async ({
      authenticatedPage: page,
      request,
    }) => {
      const { marketId, movedFrom } = await seedTheDoor(request);
      const [year, month, day] = TODAY.split('-').map(Number) as [number, number, number];
      let served: ServedArrival | null = null;
      await serveTheMovedVendor(page, marketId, () => served);
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.rows).toHaveCount(4);
      const table = `at\\stable\\s${movedFrom.replaceAll(' ', '\\s')}`;
      /** Refresh, and the roster read again, as served. */
      const reread = async () => {
        const read = page.waitForResponse(
          (res) =>
            res.request().method() === 'GET' &&
            res.url().endsWith(`/markets/${marketId}/attendance`),
        );
        await press(door.refresh);
        await read;
      };

      for (const [hour, minute] of TIMES_OF_DAY) {
        for (const [by, said] of [
          [TEST_USER.email, 'you'],
          [LONG_ORGANIZER, LONG_ORGANIZER],
        ] as const) {
          const at = new Date(year, month - 1, day, hour, minute);
          served = { checkedInAt: at.toISOString(), checkedInBy: by };
          const time = at
            .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
            .replace(/\s+(?=[AP]M$)/, ' ');
          const what = `at ${time}, by ${said}`;
          await reread();
          // The pill is the state and the time alone, in the attention tone; where they checked in
          // follows who made it on the plain line after it.
          await expect(door.status(MOVED)).toHaveText(`Checked in ${time}`);
          await expect(door.status(MOVED)).toHaveClass(/chip--attention/);
          await expect(door.statusBy(MOVED)).toHaveText(
            new RegExp(`^by ${said.replaceAll('.', '\\.')}, ${table}$`),
          );
          await toTheMiddle(door.row(MOVED));
          await settle(page);
          const heights = await expectInsideTheRow(
            door.row(MOVED),
            {
              pill: 'attendance-row-status',
              'line after it': 'attendance-row-status-by',
              'Undo?': 'attendance-undo',
            },
            what,
          );
          expect(heights.pill, `${what}, the pill is one line`).toBeLessThan(30);
          const tableLines = await door.row(MOVED).evaluate((row) => {
            // From "at": the space before it stays on the line above where the line breaks.
            const run = row.querySelector('.door-chip-where')!.firstChild!;
            const where = document.createRange();
            where.setStart(run, run.textContent!.indexOf('at'));
            where.setEnd(run, run.textContent!.length);
            return new Set([...where.getClientRects()].map((rect) => Math.round(rect.top))).size;
          });
          expect(tableLines, `${what}, "at table <code>" is on one line`).toBe(1);
          await expectWholeAddress(door.vendor(MOVED), MOVED);
          if (!size.phone) {
            // At a desk the vendor's name and address are one line each, as in the rows beside it:
            // the line after the chip breaks before "at table <code>" before the vendor does.
            const lines = await door.row(MOVED).evaluate((row) =>
              ['name', 'email'].map((part) => {
                const range = document.createRange();
                range.selectNodeContents(
                  row.querySelector(`[data-testid="vendor-identity-${part}"]`)!,
                );
                return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
                  .size;
              }),
            );
            expect(lines, `${what}, the vendor's name and address are one line each`).toEqual([
              1, 1,
            ]);
          }
          if (by === LONG_ORGANIZER) {
            await expectWholeAddress(door.statusBy(MOVED), LONG_ORGANIZER);
          }
          await expectFits(page, `the door, ${what}`);

          // Checked out at the same time by the same organizer: the departure pill, its "Undo?",
          // the row's one, and who made it on the line after it stay inside the row too.
          served = { ...served, checkedOutAt: at.toISOString(), checkedOutBy: by };
          const left = `${what}, checked out`;
          await reread();
          await expect(door.out(MOVED)).toHaveText(`Checked out ${time}`);
          await expect(door.outBy(MOVED)).toHaveText(`by ${said}`);
          await expect(door.action(MOVED, 'undo')).toHaveCount(0);
          await toTheMiddle(door.row(MOVED));
          await settle(page);
          const outHeights = await expectInsideTheRow(
            door.row(MOVED),
            {
              pill: 'attendance-row-status',
              'line after it': 'attendance-row-status-by',
              'departure pill': 'attendance-row-out',
              'line after the departure': 'attendance-row-out-by',
              'Undo?': 'attendance-undo-check-out',
            },
            left,
          );
          expect(
            outHeights['departure pill'],
            `${left}, the departure pill is one line`,
          ).toBeLessThan(30);
          if (by === LONG_ORGANIZER) {
            await expectWholeAddress(door.outBy(MOVED), LONG_ORGANIZER);
          }
          await expectFits(page, `the door, ${left}`);
        }
      }
    });
  });
}

test.describe('a desk, a section with a long name', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("gives a long table name the row's spare room, every vendor starting in one column", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      {
        marketDate: TODAY,
        intakeMode: 'form',
        vendors: [COMES, WAITING],
        namePrefix: 'E2E Door Widths',
        sectionName: 'Mezzanine and the long gallery by the loading doors',
      },
    );
    const door = new AttendanceStatusPage(page);
    await door.goto(marketId);
    await expect(door.rows).toHaveCount(2);
    const starts: number[] = [];
    for (const email of [COMES, WAITING]) {
      const tableLines = await door.table(email).evaluate((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(tableLines, `${email}'s table name is on one line`).toBe(1);
      starts.push((await door.vendor(email).boundingBox())!.x);
    }
    expect(starts[1], 'the vendors start in one column').toBe(starts[0]);
  });
});

test.describe('a narrow desk, a section with a long name', () => {
  const size = { phone: false, use: { viewport: { width: 1125, height: 800 } } };
  test.use(size.use);
  const { expectFits, expectInside } = inTheWindow(size);

  test('keeps every button in the window when the table a vendor checked in at has a long name', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedTheDoor(
      request,
      'Mezzanine and the long gallery by the loading doors',
    );
    await serveTheMovedVendor(page, marketId, () => ({
      checkedInAt: new Date().toISOString(),
      checkedInBy: LONG_ORGANIZER,
    }));
    const door = new AttendanceStatusPage(page);
    await door.goto(marketId);
    await expect(door.rows).toHaveCount(4);
    await expect(door.statusBy(MOVED)).toContainText(LONG_ORGANIZER);

    await toTheMiddle(door.row(MOVED));
    await settle(page);
    await expectInsideTheRow(
      door.row(MOVED),
      {
        'line after the pill': 'attendance-row-status-by',
        'Check out button': 'attendance-check-out',
      },
      'the vendor at another table',
    );
    await expectInsideTheRow(
      door.row(COMES),
      { 'Check in button': 'attendance-check-in' },
      'the vendor yet to come',
    );
    await expectInside(door.action(MOVED, 'check-out'), 'Check out');
    await toTheMiddle(door.row(COMES));
    await expectInside(door.action(COMES, 'check-in'), 'Check in');
    await expectFits(page, 'the door');
  });
});
