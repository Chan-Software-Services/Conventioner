import { request as apiRequest, type Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { expectWholeAddress } from './helpers/addressBreaks';
import { marketScreenPath } from './helpers/marketScreens';
import {
  detectLayout,
  gates,
  minTargetAt,
  SPACE_SCALE,
  TYPE_SCALE,
} from './helpers/layoutDetectors';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { loginViaApi, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';

const ZONE = 'Pacific/Kiritimati';
const DAY = 24 * 60 * 60 * 1000;
const dayAt = (instant: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(instant));
const NOW = Date.now();
const TODAY = dayAt(NOW);
const YESTERDAY = dayAt(NOW - DAY);
const TOMORROW = dayAt(NOW + DAY);

test.use({ timezoneId: ZONE });

const AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE = {
  email: 'e2e-the-door-organizer-of-long@example.com',
  password: 'e2epassword123',
};
const LEFT = 'door-words-left@example.com';
const STAYS = 'door-words-stays@example.com';
const NEVER = 'door-words-never@example.com';

const TIME = '\\d{1,2}:\\d{2}\\s[AP]M';

const ONE_LINE_PILL_UNDER_PX = 30;

const WORDS_THE_DOOR_SAID_BEFORE_T501 = /\b(Here|Expected|Not yet|Did not come)\b/;

let marketId: string;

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

const pageText = (page: Page) =>
  page.locator('body').evaluate((body) => {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      texts.push(node.textContent ?? '');
    }
    return texts.join('\n');
  });

async function listedUnder(
  door: AttendanceStatusPage,
  which: 'all' | 'not-checked-in' | 'checked-in' | 'checked-out',
): Promise<string[]> {
  await door.show(which);
  await expect(door.page.getByTestId(`attendance-show-${which}`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const listed = await door.rows.evaluateAll((rows) =>
    rows.map((row) => row.getAttribute('data-vendor') ?? ''),
  );
  return listed.toSorted();
}

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(
    AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.email,
    AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.password,
  );
  ({ marketId } = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    {
      marketDates: [YESTERDAY, TODAY, TOMORROW],
      vendors: [LEFT, STAYS, NEVER],
      namePrefix: 'E2E Door Words',
    },
  ));
  await grantMarketRole(request, marketId, AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE, 'editor');
  const organizer = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  await loginViaApi(
    organizer,
    BACKEND_URL,
    AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.email,
    AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.password,
  );
  for (const date of [YESTERDAY, TODAY]) {
    const owner = await request.post(`${BACKEND_URL}/markets/${marketId}/attendance`, {
      data: { vendorEmail: STAYS, date },
    });
    expect(owner.ok(), await owner.text()).toBeTruthy();
    for (const path of ['attendance', 'attendance/check-out']) {
      const res = await organizer.post(`${BACKEND_URL}/markets/${marketId}/${path}`, {
        data: { vendorEmail: LEFT, date },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
  }
  await organizer.dispose();
});

const DAYS = [
  {
    name: 'a day to come',
    date: TOMORROW,
    summary: '0 of 3 checked in',
    filters: ['All 3', 'Not checked in 3', 'Checked in 0', 'Checked out 0'],
    under: { notCheckedIn: [LEFT, STAYS, NEVER], checkedIn: [], checkedOut: [] },
  },
  {
    name: 'the day itself',
    date: TODAY,
    summary: '2 of 3 checked in',
    filters: ['All 3', 'Not checked in 1', 'Checked in 1', 'Checked out 1'],
    under: { notCheckedIn: [NEVER], checkedIn: [STAYS], checkedOut: [LEFT] },
  },
  {
    name: 'a day over',
    date: YESTERDAY,
    summary: '2 of 3 checked in',
    filters: ['All 3', 'Not checked in 1', 'Checked in 1', 'Checked out 1'],
    under: { notCheckedIn: [NEVER], checkedIn: [STAYS], checkedOut: [LEFT] },
  },
];

for (const size of PHONE_AND_DESK) {
  test.describe(`the door's words ${size.name}`, () => {
    test.use(size.use);
    const { expectFits, expectInside } = inTheWindow(size);

    for (const day of DAYS) {
      test(`on ${day.name} the door says Not checked in, Checked in and Checked out, and no other word`, async ({
        authenticatedPage: page,
      }) => {
        const door = new AttendanceStatusPage(page);
        await page.goto(`${marketScreenPath(marketId, 'attendance')}?date=${day.date}`);
        await expect(door.rows).toHaveCount(3);
        await expect(door.summary).toHaveText(day.summary);
        await expect(door.filters).toHaveText(day.filters);
        await expect(door.status(NEVER)).toHaveText('Not checked in');

        expect(await listedUnder(door, 'all')).toEqual([LEFT, NEVER, STAYS].toSorted());
        for (const [which, vendors] of [
          ['not-checked-in', day.under.notCheckedIn],
          ['checked-in', day.under.checkedIn],
        ] as const) {
          expect(await listedUnder(door, which), which).toEqual(vendors.toSorted());
        }
        const checkedOut = await listedUnder(door, 'checked-out');
        expect(checkedOut).toEqual(day.under.checkedOut.toSorted());
        if (checkedOut.length === 0) await expect(page.getByText('Nobody matches.')).toBeVisible();
        await door.show('all');

        if (day.date !== TOMORROW) {
          await expect(door.status(STAYS)).toHaveText(new RegExp(`^Checked in ${TIME}$`));
          await expect(door.statusBy(STAYS)).toHaveText('by you');
          await expect(door.status(LEFT)).toHaveText(new RegExp(`^Checked in ${TIME}$`));
          await expect(door.statusBy(LEFT)).toHaveText(
            `by ${AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.email}`,
          );
          const out = door.out(LEFT);
          await expect(out).toHaveText(new RegExp(`^Checked out ${TIME}$`));
          await expect(door.outBy(LEFT)).toHaveText(
            `by ${AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.email}`,
          );
          const drawn = (el: Element) => {
            const style = getComputedStyle(el);
            return [style.fontSize, style.color, style.backgroundColor];
          };
          const tokens = await page.evaluate(() => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--mm-black)';
            probe.style.backgroundColor = 'var(--mm-beige)';
            const muted = document.createElement('span');
            muted.style.color = 'var(--mm-text-muted)';
            document.body.append(probe, muted);
            const said = {
              chip: [
                '12px',
                getComputedStyle(probe).color,
                getComputedStyle(probe).backgroundColor,
              ],
              by: ['12px', getComputedStyle(muted).color, 'rgba(0, 0, 0, 0)'],
            };
            probe.remove();
            muted.remove();
            return said;
          });
          expect(await out.evaluate(drawn)).toEqual(tokens.chip);
          expect(await door.outBy(LEFT).evaluate(drawn)).toEqual(tokens.by);
          await out.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await expectInside(door.row(LEFT), "the checked-out vendor's row");
          const row = (await door.row(LEFT).boundingBox())!;
          for (const [chip, by] of [
            [door.status(LEFT), door.statusBy(LEFT)],
            [out, door.outBy(LEFT)],
          ] as const) {
            const chipBox = (await chip.boundingBox())!;
            const byBox = (await by.boundingBox())!;
            for (const [box, what] of [
              [chipBox, 'the chip'],
              [byBox, 'who made it'],
            ] as const) {
              expect(box.x, `${what} starts inside the row`).toBeGreaterThanOrEqual(row.x);
              expect(box.x + box.width, `${what} ends inside the row`).toBeLessThanOrEqual(
                row.x + row.width,
              );
            }
            expect(chipBox.height, 'the chip is one line').toBeLessThan(ONE_LINE_PILL_UNDER_PX);
            await expectWholeAddress(by, AN_ORGANIZER_TOO_LONG_TO_SHARE_A_PHONES_LINE.email);
            if (size.phone) {
              expect(byBox.y, 'who made it is under the chip').toBeGreaterThanOrEqual(
                chipBox.y + chipBox.height - 1,
              );
              expect(
                Math.abs(byBox.x + byBox.width - (chipBox.x + chipBox.width)),
                'who made it ends where the chip ends',
              ).toBeLessThanOrEqual(1);
            } else {
              expect(byBox.x, 'who made it is after the chip').toBeGreaterThan(
                chipBox.x + chipBox.width,
              );
              expect(
                Math.abs(byBox.y + byBox.height / 2 - (chipBox.y + chipBox.height / 2)),
                "who made it is on the chip's line",
              ).toBeLessThanOrEqual(1);
            }
          }
        }

        expect(await pageText(page)).not.toMatch(WORDS_THE_DOOR_SAID_BEFORE_T501);
        await expect(door.printSheet).toContainText('Checked in');
        await expectFits(page, `the door's list, ${day.name}`);
        await expectNoLayoutFault(page, `the door's list, ${day.name}`);
        await door.viewMap.click();
        await expect(door.viewMap).toHaveAttribute('aria-pressed', 'true');
        await expect(door.filters).toHaveCount(0);
        expect(await pageText(page)).not.toMatch(WORDS_THE_DOOR_SAID_BEFORE_T501);
      });
    }
  });
}
