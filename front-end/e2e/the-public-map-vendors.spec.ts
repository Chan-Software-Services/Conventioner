import type { Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER } from './fixtures';
import { PublicMapPage } from './pages/PublicMapPage';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedMarketDayMap, type SeededMarketDayMap } from './helpers/seedMarketDayMap';

test.describe.configure({ mode: 'serial' });

const DESIGNS_ROOM_AT_THE_LISTS_TOP_PX = 12;
const DESIGNS_ROOM_UNDER_THE_FIELD_PX = 20;

let seeded: SeededMarketDayMap;

test.beforeAll(async ({ request }) => {
  seeded = await seedMarketDayMap(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    publicMap: true,
  });
});

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(seeded.seededAt);
});

const isTheMapAnswer = (url: string, slug: string) =>
  new URL(url).pathname.endsWith(`/public/markets/${slug}/map`);

const TODAYS_ROWS = [
  /^Aisle A 1\s*Ember Ceramics\s*Table Aisle A 1, North Wing$/,
  /^Aisle A 2\s*Kiln & Co\s*Table Aisle A 2, North Wing$/,
  /^Aisle A 3\s*Loom House\s*Table Aisle A 3, North Wing$/,
  /^Aisle A 3\s*Paper Moth Press\s*Table Aisle A 3, North Wing$/,
  /^Aisle B 3\s*Salt & Sage\s*Table Aisle B 3, South Wing$/,
];

async function lengthenTheDay(page: Page, slug: string, today: string): Promise<void> {
  await page.route(
    (url) => isTheMapAnswer(url.href, slug),
    async (route) => {
      const response = await route.fetch();
      const answer = await response.json();
      const south = answer.locations.find(
        (location: { id: string }) => location.id === seeded.south.id,
      );
      const model = south.layout.tables[0];
      for (let n = 1; n <= 40; n++) {
        const tableId = `crowd-table-${n}`;
        south.layout.tables.push({ ...model, id: tableId, number: 100 + n });
        answer.seats.push({
          date: today,
          tableId,
          half: 'whole',
          name: `Crowdfixture Stall ${String(n).padStart(2, '0')}`,
          website: null,
          instagram: null,
        });
      }
      await route.fulfill({ response, json: answer });
    },
  );
}

const LONG_SECTION = 'The Long Gallery by the North Windows';

async function renameAisleA(page: Page, slug: string, name: string): Promise<void> {
  await page.route(
    (url) => isTheMapAnswer(url.href, slug),
    async (route) => {
      const response = await route.fetch();
      const answer = await response.json();
      for (const location of answer.locations) {
        for (const section of location.sections) {
          if (section.name === 'Aisle A') section.name = name;
        }
      }
      await route.fulfill({ response, json: answer });
    },
  );
}

const linesOfText = (element: Element) => {
  const text = document.createRange();
  text.selectNodeContents(element);
  return new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size;
};

async function expectInside(inner: Locator, outer: Locator): Promise<void> {
  const part = (await inner.boundingBox())!;
  const whole = (await outer.boundingBox())!;
  expect(part.x, 'starts inside').toBeGreaterThanOrEqual(whole.x);
  expect(part.x + part.width, 'ends inside').toBeLessThanOrEqual(whole.x + whole.width);
}

for (const size of PHONE_AND_DESK) {
  test.describe(`the public map's vendors ${size.name}`, () => {
    test.use(size.use);
    const { press } = inTheWindow(size);

    test('the search finds a vendor by public fields alone, and none other reaches the browser', async ({
      page,
      expectAccessible,
    }) => {
      const map = new PublicMapPage(page);
      const answered = page.waitForResponse((response) =>
        isTheMapAnswer(response.url(), seeded.slug),
      );
      await map.goto(seeded.slug);
      const received = await (await answered).text();
      for (const vendor of seeded.vendors) {
        expect(received).not.toContain(vendor.email);
        expect(received).not.toContain(vendor.fullName);
        expect(received).not.toContain(vendor.preferredName);
      }

      const salt = seeded.vendors.find((vendor) => vendor.answers.businessName === 'Salt & Sage')!;
      const offered = async (words: string) => {
        await map.searchInput.fill(words);
        await expect(map.searchList).toBeVisible();
      };

      for (const words of [
        'salt & sage',
        'salt-and-sage.test',
        'example_sage',
        '@example_sage',
        'Aisle B 3',
        'aisleb3',
        'aisle b',
      ]) {
        await offered(words);
        await expect(map.searchOptions, `"${words}" finds Salt & Sage`).toHaveText([
          /^Salt & Sage\s*Table Aisle B 3, South Wing$/,
        ]);
      }

      await offered('example');
      await expect(map.searchOptions).toHaveText([
        /^Ember Ceramics/,
        /^Kiln & Co/,
        /^Loom House/,
        /^Salt & Sage/,
      ]);
      await expectAccessible('the public map, the search open');
      await expect(map.vendors, 'the words filter no row').toHaveText(TODAYS_ROWS);

      for (const words of [salt.email, salt.fullName, salt.preferredName]) {
        await offered(words);
        await expect(map.searchOptions).toHaveCount(0);
        await expect(map.searchNone).toHaveText(`No vendor matches "${words}".`);
      }
    });

    test("a pick opens the vendor's hall and card, and empties the field", async ({ page }) => {
      const map = new PublicMapPage(page);
      await map.goto(seeded.slug);
      await expect(map.locationSelect).toHaveValue(seeded.north.id);

      await map.searchInput.fill('aisleb3');
      await press(map.searchOptions.first());
      await expect(map.map).toHaveAccessibleName(/^South Wing layout/);
      await expect(map.locationSelect).toHaveValue(seeded.south.id);
      await expect(map.card).toContainText('Aisle B 3');
      await expect(map.card).toContainText('Salt & Sage');
      await expect(page).toHaveURL(new RegExp(`location=${seeded.south.id}&table=south-table-3`));
      await expect(map.searchInput).toHaveValue('');
      await expect(size.phone ? map.cardClose : map.searchInput).toBeFocused();
      await expect(map.searchList).toBeHidden();
      await expect(map.vendors).toHaveText(TODAYS_ROWS);
      await expect(map.vendors.filter({ hasText: 'Salt & Sage' })).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expect(map.dayMap).toBeInViewport();
    });

    test('lists every named vendor of the day with no count, and a press opens their table', async ({
      page,
    }) => {
      const map = new PublicMapPage(page);
      await map.goto(seeded.slug);
      await expect(map.vendors).toHaveText(TODAYS_ROWS);
      await expect(map.vendorsPanel).toHaveAccessibleName('Vendors');
      await expect(page.getByTestId('public-map-vendors-count')).toHaveCount(0);
      await expect(map.vendorsPanel.getByText(/\d+ vendors?\b/)).toHaveCount(0);

      await press(map.vendors.filter({ hasText: 'Loom House' }));
      await expect(page).toHaveURL(new RegExp(`location=${seeded.north.id}&table=north-table-3`));
      await expect(map.card).toContainText('Loom House');
      await expect(map.vendors.filter({ hasText: 'Kiln & Co' })).not.toHaveAttribute(
        'aria-current',
      );
      await expect(map.dayMap).toBeInViewport();
    });

    test("a long table code leaves the vendor's name its line, in the list and on the card", async ({
      page,
    }) => {
      await renameAisleA(page, seeded.slug, LONG_SECTION);
      const map = new PublicMapPage(page);
      await map.goto(seeded.slug);
      const row = map.vendors.filter({ hasText: 'Ember Ceramics' });
      expect(await map.vendorName(row).evaluate(linesOfText), "the name's lines").toBe(1);
      const code = map.vendorCode(row);
      await expect(code).toHaveText(`${LONG_SECTION} 1`);
      await expectInside(code, row);

      await press(row);
      await expect(map.cardCode).toHaveText(`${LONG_SECTION} 1`);
      await expectInside(map.cardCode, map.card);
      await expectInside(map.cardClose, map.card);
      await expect(map.cardHall).toHaveText('North Wing');
      expect(await map.cardHall.evaluate(linesOfText), "the hall's lines on the card").toBe(1);
    });

    test('a section named in one long word leaves the zoom clear of the legend', async ({
      page,
    }) => {
      await renameAisleA(page, seeded.slug, 'Northwindowgallery'.repeat(3));
      const map = new PublicMapPage(page);
      await map.goto(seeded.slug);
      const legend = (await map.sectionLegend.boundingBox())!;
      const zoom = (await map.zoomIn.boundingBox())!;
      const overlaps =
        legend.x < zoom.x + zoom.width &&
        zoom.x < legend.x + legend.width &&
        legend.y < zoom.y + zoom.height &&
        zoom.y < legend.y + legend.height;
      expect(overlaps, 'the legend over the zoom').toBe(false);
      await expectInside(map.sectionLegend, map.dayMap);
    });

    test('the list fades under the field once scrolled, and covers nothing at the top', async ({
      page,
    }) => {
      await lengthenTheDay(page, seeded.slug, seeded.today);
      const map = new PublicMapPage(page);
      await map.goto(seeded.slug);
      await expect(map.vendors).toHaveCount(45);
      await expect(map.vendorsFade).toHaveCount(0);

      const first = map.vendors.first();
      const box = (await first.boundingBox())!;
      const listBox = (await map.vendorsList.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(listBox.y);
      expect(box.y - listBox.y, "the first row's room at the list's top").toBeCloseTo(
        DESIGNS_ROOM_AT_THE_LISTS_TOP_PX,
        0,
      );
      const field = (await map.searchInput.boundingBox())!;
      expect(box.y - (field.y + field.height), 'the first row under the field').toBeCloseTo(
        DESIGNS_ROOM_UNDER_THE_FIELD_PX,
        0,
      );
      const atTop = await page.evaluate(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.closest('[data-testid="public-map-vendor"]')
            ?.textContent ?? null,
        { x: box.x + box.width / 2, y: box.y + 3 },
      );
      expect(atTop).toContain(await first.textContent());

      await map.vendorsList.evaluate((list) => list.scrollTo({ top: 200 }));
      await expect.poll(() => map.vendorsList.evaluate((list) => list.scrollTop)).toBe(200);
      await expect(map.vendorsFade).toBeVisible();
      const fade = (await map.vendorsFade.boundingBox())!;
      expect(Math.abs(fade.y - listBox.y)).toBeLessThan(1);
      expect(Math.abs(fade.width - listBox.width)).toBeLessThan(1);

      await map.vendorsList.evaluate((list) => list.scrollTo({ top: 0 }));
      await expect(map.vendorsFade).toHaveCount(0);
    });
  });
}
