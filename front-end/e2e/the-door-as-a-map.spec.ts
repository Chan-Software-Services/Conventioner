import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER } from './fixtures';
import {
  detectLayout,
  gates,
  minTargetAt,
  SPACE_SCALE,
  TYPE_SCALE,
} from './helpers/layoutDetectors';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedMarketDayMap, type SeededMarketDayMap } from './helpers/seedMarketDayMap';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { LoginPage } from './pages/LoginPage';

const VIEWER = { email: 'e2e-door-map-viewer@example.com', password: 'e2epassword123' };

const ROSTER_REREAD_EVERY_MS = 15_000;

const STATES = ['Checked in', 'Checked out', 'Not checked in'];

const OLD_WORDS = ['Here', 'Expected', 'Did not come', 'here with no table'];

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

const paintAndToken = (shape: Locator) =>
  shape.evaluate((element) => {
    const token = /^var\((--[\w-]+)\)$/.exec(element.getAttribute('fill') ?? '')?.[1] ?? '';
    const probe = document.createElement('span');
    probe.style.color = `var(${token})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return { token, fill: getComputedStyle(element).fill, colour };
  });

function aisleA(seeded: SeededMarketDayMap) {
  const [ember, kiln, loom, moth] = seeded.vendors;
  return { ember: ember!.email, kiln: kiln!.email, loom: loom!.email, moth: moth!.email };
}

async function expectAround(mark: Locator, target: Locator): Promise<void> {
  const round = (await mark.boundingBox())!;
  const box = (await target.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  expect(x).toBeGreaterThan(round.x);
  expect(x).toBeLessThan(round.x + round.width);
  expect(y).toBeGreaterThan(round.y);
  expect(y).toBeLessThan(round.y + round.height);
  expect(round.width).toBeLessThan(box.width * 1.5);
}

async function openTheMap(page: Page, seeded: SeededMarketDayMap): Promise<AttendanceStatusPage> {
  const door = new AttendanceStatusPage(page);
  await door.goto(seeded.marketId, seeded.today);
  await expect(door.viewList).toHaveAttribute('aria-pressed', 'true');
  await door.viewMap.click();
  await expect(door.viewMap).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]view=map(&|$)/);
  await expect(page).toHaveURL(new RegExp(`[?&]date=${seeded.today}(&|$)`));
  await expect(door.map).toBeVisible();
  return door;
}

for (const size of PHONE_AND_DESK) {
  test.describe(`the door as a map ${size.name}`, () => {
    test.use(size.use);
    const { press, expectFits } = inTheWindow(size);

    test("draws each table by its vendor's arrival and opens the vendor pressed", async ({
      authenticatedPage: page,
      request,
      expectAccessible,
    }) => {
      const seeded = await seedMarketDayMap(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
      );
      const vendors = aisleA(seeded);
      await page.clock.install();
      const door = await openTheMap(page, seeded);
      await expectFits(page, 'The door as a map');
      await expectAccessible('the door as a map');

      await expect(page.getByTestId('attendance-show-all')).toHaveCount(0);
      await expect(door.rows).toHaveCount(0);
      await expect(door.legend).toHaveText([...STATES, 'No vendor']);
      for (const old of OLD_WORDS) await expect(door.dayMap).not.toContainText(old);
      if (!size.phone) {
        const bottom = async (locator: typeof door.legend) => {
          const box = (await locator.boundingBox())!;
          return box.y + box.height;
        };
        const height = page.viewportSize()!.height;
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        expect(await bottom(page.getByTestId('day-map-zoom'))).toBeLessThanOrEqual(height);
        expect(await bottom(door.legend.last())).toBeLessThanOrEqual(height);
        const toolsBottom = await bottom(door.tools);
        const mapTop = (await door.mapFrame.boundingBox())!.y;
        expect(Math.round(mapTop - toolsBottom)).toBe(24);
      }

      expect(await door.tone('Aisle A 1')).toBe('filled');
      expect(await door.tone('Aisle A 2')).toBe('outlined');
      expect(await door.tone('Aisle A 3', 'left')).toBe('outlined');
      expect(await door.tone('Aisle A 3', 'right')).toBe('outlined');
      expect(await door.tone('Aisle A 4')).toBe('free');

      await press(door.mapTable('Aisle A 2'));
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'false');
      await expect(door.drawerEmail).toHaveText(vendors.kiln);
      await expect(page).toHaveURL(/[?&]view=map(&|$)/);
      await expect(page.getByTestId('vendor-drawer-tab-application')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await page.goBack();
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
      await expect(door.map).toBeVisible();
      await expect(page).toHaveURL(/[?&]view=map(&|$)/);
      await expect(page).not.toHaveURL(/vendor=/);

      for (const [half, email] of [
        ['left', vendors.loom],
        ['right', vendors.moth],
      ] as const) {
        await press(door.mapTable('Aisle A 3', half));
        await expect(door.drawerEmail).toHaveText(email);
        await door.drawerClose.click();
        await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
      }

      await press(door.mapTable('Aisle A 4'));
      await expect(door.mapNote).toHaveText(/^Table Aisle A 4: no vendor on \w{3} \d+, \d{4}\.$/);
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');

      await door.viewList.click();
      await door.checkIn(vendors.kiln);
      await expect(door.status(vendors.kiln)).not.toHaveText('Not checked in');
      await door.action(vendors.ember, 'check-out').click();
      await expect(door.out(vendors.ember)).toBeVisible();
      await door.viewMap.click();
      await expect.poll(() => door.tone('Aisle A 2')).toBe('filled');
      expect(await door.tone('Aisle A 1')).toBe('checkedOut');
      const top = door.mapTable('Aisle A 1').getByTestId('layout-table-top').first();
      const painted = await paintAndToken(top);
      expect(painted.token).toMatch(/^--layout-section-\d-out$/);
      expect(painted.fill).toBe(painted.colour);
      await expect(top).toHaveAttribute(
        'stroke',
        `var(${painted.token.replace(/-out$/, '-edge')})`,
      );
      await expect(door.mapTable('Aisle A 1')).toHaveAccessibleName(/, checked out$/);
      await expect(door.mapTable('Aisle A 2')).toHaveAccessibleName(/, checked in$/);
      await expect(door.mapTable('Aisle A 3', 'left')).toHaveAccessibleName(/, not checked in$/);
      await expect(door.legend).toHaveText([...STATES, 'No vendor']);
      for (const old of OLD_WORDS) await expect(door.dayMap).not.toContainText(old);
      await expectFits(page, 'The door as a map, a vendor checked out');
      await expectNoLayoutFault(page, 'The door as a map, a vendor checked out');

      const elsewhere = await request.post(`${BACKEND_URL}/markets/${seeded.marketId}/attendance`, {
        data: { vendorEmail: vendors.moth, date: seeded.today },
      });
      expect(elsewhere.ok(), await elsewhere.text()).toBeTruthy();
      await page.clock.runFor(ROSTER_REREAD_EVERY_MS);
      await expect.poll(() => door.tone('Aisle A 3', 'right')).toBe('filled');
      expect(await door.tone('Aisle A 3', 'left')).toBe('outlined');
      expect(await door.tone('Aisle A 1')).toBe('checkedOut');

      await page.reload();
      await expect(door.viewMap).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(new RegExp(`[?&]date=${seeded.today}(&|$)`));
      await expect(page.getByTestId('day-map-locations')).toHaveCount(0);
      await door.locationSelect.selectOption({ label: 'South Wing' });
      await expect(page).toHaveURL(/[?&]location=loc-south-wing(&|$)/);
      await expect(door.mapTable('Aisle B 1')).toBeVisible();
      await expect(door.legend).toHaveText(STATES);
      await expectFits(page, 'The door as a map, South Wing');
    });

    if (size.phone) {
      test('a tap that opens the drawer is not closed by its own click, however late the click comes', async ({
        authenticatedPage: page,
        request,
      }) => {
        const seeded = await seedMarketDayMap(
          request,
          BACKEND_URL,
          TEST_USER.email,
          TEST_USER.password,
        );
        const vendors = aisleA(seeded);
        await page.addInitScript(() => {
          const seen = { ended: 0, onOverlay: 0 };
          (window as unknown as { tapSeen: typeof seen }).tapSeen = seen;
          window.addEventListener('pointerup', (event) => {
            if (event.pointerType !== 'touch') return;
            const until = performance.now() + 120;
            while (performance.now() < until);
          });
          window.addEventListener('touchend', () => {
            seen.ended += 1;
            document
              .getAnimations()
              .filter(
                (a) =>
                  (a.effect as KeyframeEffect).target?.getAttribute('data-testid') ===
                  'vendors-detail-overlay',
              )
              .forEach((a) => a.finish());
          });
          window.addEventListener(
            'click',
            (event) => {
              const target = event.target instanceof Element ? event.target : null;
              if (target?.getAttribute('data-testid') === 'vendors-detail-overlay') {
                seen.onOverlay += 1;
              }
            },
            true,
          );
        });
        const door = await openTheMap(page, seeded);
        const tapSeen = () =>
          page.evaluate(
            () =>
              new Promise<{ ended: number; onOverlay: number }>((done) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() =>
                    done(
                      (window as unknown as { tapSeen: { ended: number; onOverlay: number } })
                        .tapSeen,
                    ),
                  ),
                ),
              ),
          );
        for (const [at, [half, email]] of (
          [
            ['left', vendors.loom],
            ['right', vendors.moth],
          ] as const
        ).entries()) {
          await door.mapTable('Aisle A 3', half).tap();
          await expect(door.drawerEmail).toHaveText(email);
          await expect
            .poll(async () => (await tapSeen()).ended, { message: 'the tap lifts' })
            .toBe(at + 1);
          expect((await tapSeen()).onOverlay, 'no click of the tap falls on the overlay').toBe(0);
          await expect(door.drawer).toHaveAttribute('aria-hidden', 'false');
          await expect(page).toHaveURL(/[?&]vendor=/);
          await door.drawerClose.click();
          await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
        }
      });
    }

    test('the search finds one vendor, and a pick opens their drawer and outlines their table', async ({
      authenticatedPage: page,
      request,
    }) => {
      const seeded = await seedMarketDayMap(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
      );
      const vendors = aisleA(seeded);
      const door = await openTheMap(page, seeded);
      const search = door.mapSearch;
      const marks = door.map.getByTestId('layout-map-read');
      await expect(search.field).toHaveAttribute('placeholder', 'Name, email or table');
      await expect(page.getByRole('combobox', { name: 'Find a vendor' })).toBeVisible();
      await expect(door.search).toHaveCount(0);

      await search.field.fill('Aisle A');
      await expect(search.options).toHaveCount(4);
      expect(await search.offered()).toEqual(
        [vendors.ember, vendors.kiln, vendors.loom, vendors.moth].sort(),
      );
      await expect(search.option(vendors.moth)).toContainText('Table Aisle A 3, right half');
      await expect(marks).toHaveCount(0);
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
      const listBox = (await search.list.boundingBox())!;
      const onTop = await page.evaluate(
        ([x, y]) =>
          Boolean(
            document
              .elementFromPoint(x!, y!)
              ?.closest('[data-testid="attendance-map-search-list"]'),
          ),
        [listBox.x + listBox.width / 2, listBox.y + listBox.height / 2],
      );
      expect(onTop, 'the list lies over the map, nothing over it').toBe(true);
      const fieldBox = (await search.field.boundingBox())!;
      expect(Math.abs(listBox.x - fieldBox.x)).toBeLessThanOrEqual(1);
      expect(listBox.width).toBeLessThanOrEqual(Math.min(fieldBox.width, 512) + 1);
      expect(listBox.y + listBox.height).toBeGreaterThan(
        (await door.bar.boundingBox())!.y + (await door.bar.boundingBox())!.height,
      );
      await expectFits(page, 'The door as a map, its search open');

      await search.field.fill('Aisle A 3');
      await expect(search.options).toHaveCount(2);
      const second = await search.options.nth(1).getAttribute('data-value');
      await search.field.press('ArrowDown');
      await expect(search.field).toHaveAttribute(
        'aria-activedescendant',
        (await search.options.nth(1).getAttribute('id'))!,
      );
      await search.field.press('Enter');
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'false');
      await expect(door.drawerEmail).toHaveText(second!);
      await expect(marks).toHaveCount(1);
      await expectAround(
        marks,
        door.mapTable('Aisle A 3', second === vendors.moth ? 'right' : 'left'),
      );
      await expect(search.field).toHaveValue('');
      await expect(search.list).toHaveCount(0);

      await door.drawerClose.click();
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
      await expect(marks).toHaveCount(0);

      const femi = seeded.vendors.find((one) => one.today.tableCode === 'Aisle B 3')!;
      await search.field.fill(femi.preferredName);
      await expect(search.options).toHaveCount(1);
      await expect(search.option(femi.email)).toContainText('Table Aisle B 3, a whole table');
      await search.field.press('Enter');
      await expect(door.drawerEmail).toHaveText(femi.email);
      await expect(page).toHaveURL(/[?&]location=loc-south-wing(&|$)/);
      await expect(door.locationSelect).toHaveValue('loc-south-wing');
      await expect(marks).toHaveCount(1);
      await expectAround(marks, door.mapTable('Aisle B 3'));

      await page.goBack();
      await expect(door.drawer).toHaveAttribute('aria-hidden', 'true');
      await expect(door.locationSelect).toHaveValue('loc-south-wing');
      await expect(door.mapTable('Aisle B 3')).toBeVisible();
      await expect(marks).toHaveCount(0);
    });
  });
}

test.describe('a Viewer', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('reads the map and opens the drawer, and nothing on the map writes', async ({
    page,
    request,
  }) => {
    ensureVerifiedUser(VIEWER.email, VIEWER.password);
    const seeded = await seedMarketDayMap(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await grantMarketRole(request, seeded.marketId, VIEWER, 'viewer');

    const login = new LoginPage(page);
    await login.login(VIEWER.email, VIEWER.password);
    await login.waitForMarkets();

    const writes: string[] = [];
    page.on('request', (sent) => {
      if (sent.method() !== 'GET' && new URL(sent.url()).pathname.startsWith('/api/markets/')) {
        writes.push(`${sent.method()} ${sent.url()}`);
      }
    });
    const door = await openTheMap(page, seeded);
    expect(await door.tone('Aisle A 1')).toBe('filled');
    await expect(door.checkIns).toHaveCount(0);
    await door.mapTable('Aisle A 1').click();
    await expect(door.drawerEmail).toHaveText(aisleA(seeded).ember);
    await door.drawerClose.click();
    await door.mapTable('Aisle A 4').click();
    await expect(door.mapNote).toBeVisible();
    expect(writes).toEqual([]);
  });
});
