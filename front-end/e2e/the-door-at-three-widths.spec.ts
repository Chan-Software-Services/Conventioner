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

const SECTION_WITH_A_LONG_TABLE_CODE = 'North Gallery Annex';
const TODAY = calendarToday();
const at = Date.now();
const COMES = `door-comes-${at}@example.com`;
const MOVED = `door-moved-${at}@example.com`;
const FREED = `door-freed-${at}@example.com`;
const WAITING = `door-waiting-${at}@example.com`;

const THREE_WINDOWS = [
  { ...PHONE_AND_DESK[0], rows: 1 },
  {
    name: 'on a tablet',
    phone: false,
    use: {
      viewport: { width: 768, height: 1024 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    },
    rows: 1,
  },
  { ...PHONE_AND_DESK[1], rows: 4 },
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

async function seedTheDoor(
  request: APIRequestContext,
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
      sectionName: SECTION_WITH_A_LONG_TABLE_CODE,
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

const toTheMiddle = (row: Locator) =>
  row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));

const columnsOf = (page: Page, email: string) =>
  new AttendanceStatusPage(page)
    .row(email)
    .evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(' ').length);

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

      await expect(door.updated).toHaveText('Updated just now');
      const reread = page.waitForResponse(
        (res) =>
          res.request().method() === 'GET' && res.url().endsWith(`/markets/${marketId}/attendance`),
      );
      await press(door.refresh);
      expect((await reread).ok()).toBeTruthy();
      await expect(door.updated).toHaveText('Updated just now');
      await expect(door.refreshError).toHaveCount(0);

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

      await expectFits(page, 'the door');
      await expectNoLayoutFault(page, 'the door');
      for (const email of [COMES, MOVED, FREED, WAITING]) {
        await toTheMiddle(door.row(email));
        await expectInside(door.row(email), `${email}'s row`);
        await expectWholeAddress(door.vendor(email), email);
      }
      expect(await columnsOf(page, COMES), 'the row layout').toBe(size.rows);

      await toTheMiddle(door.row(COMES));
      await press(door.row(COMES).getByTestId('attendance-check-in'));
      await expect(door.status(COMES)).toHaveText(/^Checked in \d{1,2}:\d{2}\s[AP]M$/);
      await expect(door.statusBy(COMES)).toHaveText('by you');
      await expect(door.status(COMES)).toHaveClass(/chip--positive/);
      await expect(door.summary).toHaveText('2 of 3 checked in');
      await expectInside(door.row(COMES), 'the row checked in');
      await expectFits(page, 'the door, a vendor checked in');
      await expectNoLayoutFault(page, 'the door, a vendor checked in');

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

const TIMES_OF_DAY = [
  [13, 11],
  [11, 55],
  [10, 0],
  [12, 58],
] as const;

const LONG_ORGANIZER = 'e2e-the-door-organizer-of-long@example.com';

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
      let served: {
        checkedInAt: string;
        checkedInBy: string;
        checkedOutAt?: string;
        checkedOutBy?: string;
      } | null = null;
      await page.route(
        (url) => url.pathname.endsWith(`/markets/${marketId}/attendance`),
        async (route) => {
          if (route.request().method() !== 'GET' || !served) return route.fallback();
          const response = await route.fetch();
          const body = (await response.json()) as {
            roster: {
              vendorEmail: string;
              checkedInAt?: string;
              checkedInBy?: string;
              checkedOutAt?: string;
              checkedOutBy?: string;
            }[];
          };
          for (const row of body.roster) {
            if (row.vendorEmail === MOVED) Object.assign(row, served);
          }
          await route.fulfill({ response, json: body });
        },
      );
      const door = new AttendanceStatusPage(page);
      await door.goto(marketId);
      await expect(door.rows).toHaveCount(4);
      const table = `at\\stable\\s${movedFrom.replaceAll(' ', '\\s')}`;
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
            const run = row.querySelector('.door-chip-where')!.firstChild!;
            const where = document.createRange();
            where.setStart(run, run.textContent!.indexOf('at'));
            where.setEnd(run, run.textContent!.length);
            return new Set([...where.getClientRects()].map((rect) => Math.round(rect.top))).size;
          });
          expect(tableLines, `${what}, "at table <code>" is on one line`).toBe(1);
          await expectWholeAddress(door.vendor(MOVED), MOVED);
          if (!size.phone) {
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
