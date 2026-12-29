import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import {
  LAYOUT_FLOORPLAN_PATH,
  seedLayout,
  seedRow,
  storedLayoutTables,
  type SeedTable,
  type SeedZone,
  type SeededLayout,
  type StoredLayoutTable,
} from './helpers/seeds';
import { apart as separation, cornersOf as tableCorners } from './helpers/tableShapes';

const SIX_FOOT = { widthMm: 1830, depthMm: 760 };
const A_PIXEL_MM = 60;
const DIGITS_OF_A_PLACE_FOUND_BY_HALVING = 1;
const MOST_TABLES_INSIDE_THE_HALL = 12;
const SPARE_TABLE_THAT_ABSORBS_A_PIXEL = 0.5;

async function open(
  page: Page,
  request: APIRequestContext,
  tables: SeedTable[] = [],
  zones: SeedZone[] = [],
  tool: 'row' | 'fill' = 'row',
): Promise<{ layout: LayoutPage; seeded: SeededLayout }> {
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables,
    zones,
  });
  const layout = new LayoutPage(page);
  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.stage).toBeVisible();
  await expect(layout.tables).toHaveCount(tables.length);
  if (tool === 'fill') {
    await layout.toolFill.click();
    await expect(layout.fillView).toBeVisible();
  } else {
    await layout.toolRow.click();
    await expect(layout.rowGap).toBeVisible();
  }
  return { layout, seeded };
}

async function stored(request: APIRequestContext, marketId: string) {
  const tables = await storedLayoutTables(request, BACKEND_URL, marketId);
  return [...tables].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
}

function leastSeparation(tables: StoredLayoutTable[]): number {
  let least = Infinity;
  for (let i = 0; i < tables.length; i += 1) {
    for (let j = i + 1; j < tables.length; j += 1) {
      least = Math.min(
        least,
        separation(tableCorners(tables[i], SIX_FOOT), tableCorners(tables[j], SIX_FOOT)),
      );
    }
  }
  return least;
}

const steps = (tables: StoredLayoutTable[]) =>
  tables
    .slice(1)
    .map((table, i) => Math.hypot(table.xMm - tables[i].xMm, table.yMm - tables[i].yMm));

async function standBeside(layout: LayoutPage) {
  await layout.rowBeside.check();
  await expect(layout.rowFlip).toBeVisible();
  await layout.rowBeside.blur();
}

async function dragAndPlace(
  layout: LayoutPage,
  page: Page,
  from: [number, number],
  to: [number, number],
  options: Parameters<LayoutPage['drag']>[2] = {},
) {
  await layout.drag(from, to, options);
  await expect(layout.rowPoints).toHaveCount(2);
  await page.keyboard.press('Enter');
}

test.describe('Rows fill a hall', () => {
  test('a hall shown whole is fitted again as the window is made taller, then narrower, then as it was, and a view zoomed is kept', async ({
    authenticatedPage: page,
    request,
  }) => {
    const corners: SeedTable[] = [
      { section: 'sec-gold', at: [1500, 500] },
      { section: 'sec-gold', at: [28_500, 22_000] },
    ];
    const { layout } = await open(page, request, corners);
    const whole = async () => {
      const stage = (await layout.stage.boundingBox())!;
      for (const name of ['Gold row 1, Standard 6 ft', 'Gold row 2, Standard 6 ft']) {
        const table = (await layout.tableTop(name).boundingBox())!;
        if (
          table.x < stage.x ||
          table.y < stage.y ||
          table.x + table.width > stage.x + stage.width ||
          table.y + table.height > stage.y + stage.height
        ) {
          return false;
        }
      }
      return true;
    };
    const shown = () =>
      layout.map.evaluate((svg) => {
        const { width, height } = (svg as SVGSVGElement).viewBox.baseVal;
        return { width, height };
      });
    const desk = page.viewportSize()!;
    await expect.poll(whole).toBe(true);
    const fitted = (await layout.zoom.textContent())!;

    await page.setViewportSize({ width: desk.width, height: desk.height + 280 });
    await expect(layout.zoom).not.toHaveText(fitted);
    await expect.poll(whole).toBe(true);
    const taller = (await layout.zoom.textContent())!;
    await page.setViewportSize({ width: 700, height: desk.height + 280 });
    await expect(layout.zoom).not.toHaveText(taller);
    await expect.poll(whole).toBe(true);
    await page.setViewportSize(desk);
    await expect(layout.zoom).toHaveText(fitted);
    await expect.poll(whole).toBe(true);

    await layout.zoomIn.click();
    await expect(layout.zoom).not.toHaveText(fitted);
    const zoomed = (await layout.zoom.textContent())!;
    const before = await shown();
    await page.setViewportSize({ width: desk.width, height: desk.height + 280 });
    await expect.poll(async () => (await shown()).height).toBeGreaterThan(before.height + 1000);
    await expect(layout.zoom).toHaveText(zoomed);
    expect((await shown()).width).toBeCloseTo(before.width, 0);
  });

  test('a straight drag of 20 m waits with ten tables touching, placed by Enter centred on the line, and nine with a gap of 30 cm, the count following the drag', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await expect(layout.hint).toContainText('Click along a wall. A sharp turn makes a corner.');
    await expect(layout.rowCentred).toBeChecked();
    await expect(layout.rowStandChoices.first()).toHaveAccessibleName('Centred on the line');

    await layout.drag([2000, 3000], [22_000, 3000], {
      hold: async () => {
        await expect(layout.rowCount).toHaveText('10 tables');
        await expect(layout.rowTables).toHaveCount(10);
      },
    });
    await expect(layout.announcement).toHaveText('Line drawn. 10 tables. Enter places it.');
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.rowTables).toHaveCount(10);
    await expect(layout.rowGhosts).toHaveCount(0);
    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.tables).toHaveCount(10);
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 10.');

    let tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(10);
    expect(Math.abs(tables[0].xMm - 2915)).toBeLessThan(2 * A_PIXEL_MM);
    expect(Math.abs(tables[0].yMm - 3000)).toBeLessThan(2 * A_PIXEL_MM);
    for (const step of steps(tables)) expect(step).toBeCloseTo(1830, 1);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    expect(new Set(tables.map((table) => table.rotation))).toEqual(new Set([0]));

    await layout.rowGap.fill('30');
    await layout.saved(() =>
      dragAndPlace(layout, page, [2000, 8000], [22_000, 8000], {
        hold: async () => {
          await expect(layout.rowCount).toHaveText('9 tables');
        },
      }),
    );
    await expect(layout.announcement).toHaveText('Added Gold row 11 to 19.');
    tables = (await stored(request, seeded.marketId)).slice(10);
    expect(tables).toHaveLength(9);
    for (const step of steps(tables)) expect(step).toBeCloseTo(2130, 1);
    for (let i = 1; i < tables.length; i += 1) {
      const apart = separation(
        tableCorners(tables[i - 1], SIX_FOOT),
        tableCorners(tables[i], SIX_FOOT),
      );
      expect(apart).toBeGreaterThanOrEqual(299.95);
      expect(apart).toBeLessThanOrEqual(300.05);
    }
  });

  test('three Shift-clicks along a curved wall and a double-click place the count the pointer showed, every table inside the wall and none overlapping, numbered the way it was drawn', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    const centre = [9000, 8000] as const;
    const onWall = (degrees: number): [number, number] => {
      const turn = (degrees * Math.PI) / 180;
      return [centre[0] + 5000 * Math.cos(turn), centre[1] + 5000 * Math.sin(turn)];
    };
    await page.keyboard.down('Shift');

    await layout.clickAt(onWall(0));
    await expect(layout.rowPoints).toHaveCount(1);
    await layout.hoverAt(onWall(45));
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.rowCount).toHaveText(/^0 tables \(\d+ with a point here\)$/);
    await layout.clickAt(onWall(45));
    await layout.hoverAt(onWall(90));
    await expect(layout.rowLines).toHaveCount(1);
    const [laid, shown] = (await layout.rowCount.textContent())!.match(/\d+/g)!.map(Number);
    expect(laid).toBeGreaterThanOrEqual(1);
    expect(shown).toBeGreaterThan(laid);
    await expect(layout.rowTables).toHaveCount(laid);
    const ghosts = await layout.rowGhosts.count();
    expect(ghosts).toBeGreaterThanOrEqual(shown - laid);
    expect(ghosts).toBeLessThanOrEqual(shown);

    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();

    await layout.saved(() => layout.doubleClickAt(onWall(90)));
    await page.keyboard.up('Shift');
    await expect(layout.tables).toHaveCount(shown);
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText(`Added Gold row 1 to ${shown}.`);

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(shown);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    const fromCentre = (point: { xMm: number; yMm: number }) =>
      Math.hypot(point.xMm - centre[0], point.yMm - centre[1]);
    for (const table of tables) {
      for (const corner of tableCorners(table, SIX_FOOT)) {
        expect(fromCentre(corner)).toBeLessThan(5000 + 2 * A_PIXEL_MM);
      }
      expect(fromCentre(table)).toBeLessThan(5000 - 300);
      expect(fromCentre(table)).toBeGreaterThan(5000 - 760 - 2 * A_PIXEL_MM);
    }
    for (let i = 1; i < tables.length; i += 1) {
      const apart = separation(
        tableCorners(tables[i - 1], SIX_FOOT),
        tableCorners(tables[i], SIX_FOOT),
      );
      expect(apart).toBeLessThan(0.1);
    }
    const angles = tables.map((table) => Math.atan2(table.yMm - centre[1], table.xMm - centre[0]));
    expect(angles).toEqual([...angles].sort((a, b) => a - b));
    await expect(layout.table('Gold row 1, Standard 6 ft')).toBeVisible();
    await expect(layout.table(`Gold row ${shown}, Standard 6 ft`)).toBeVisible();
  });

  test('three clicks round an L-shaped wall give two straight runs meeting at a corner, placed by Enter', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    await layout.clickAt([3000, 3000]);
    await layout.clickAt([11_000, 3000]);
    await layout.clickAt([11_000, 11_000]);
    await expect(layout.rowPoints).toHaveCount(3);
    await expect(layout.rowLines).toHaveCount(2);
    await expect(layout.rowCount).toHaveText('7 tables');

    await layout.saved(() => page.keyboard.press('Enter'));
    const tables = await stored(request, seeded.marketId);
    expect(tables.map((table) => table.rotation)).toEqual([0, 0, 0, 0, 90, 90, 90]);
    const along = tables.slice(0, 4);
    const down = tables.slice(4);
    expect(new Set(along.map((table) => table.yMm)).size).toBe(1);
    expect(new Set(down.map((table) => table.xMm)).size).toBe(1);
    expect(Math.abs(along[0].yMm - 3380)).toBeLessThan(2 * A_PIXEL_MM);
    expect(Math.abs(down[0].xMm - 10_620)).toBeLessThan(2 * A_PIXEL_MM);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
  });

  test(`a Gap or an Aisle that is no length says what it takes, as Fill's Aisle does, the Aisle only of more than one row, and no row is shown, counted or placed until it is mended; "Row of N…" is kept off and says why`, async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    const gapError = page.getByTestId('layout-row-gap-error');
    const aisleError = page.getByTestId('layout-row-aisle-error');

    await layout.rowGap.fill('-5');
    await expect(layout.rowGap).toHaveAttribute('aria-invalid', 'true');
    await expect(gapError).toHaveText("Type the gap's width in centimetres, 0 to 1,000.");
    await expect(layout.rowGap).toHaveAttribute('aria-describedby', 'layout-row-gap-error');

    await layout.clickAt([2000, 3000]);
    await layout.clickAt([22_000, 3000]);
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.rowCount).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(layout.announcement).toHaveText(
      "Tables on the left of the line. Type the gap's width in centimetres, 0 to 1,000.",
    );
    await page.keyboard.press('f');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText(
      "Type the gap's width in centimetres, 0 to 1,000.",
    );
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.tables).toHaveCount(0);

    await layout.rowGap.fill('0');
    await expect(gapError).toHaveCount(0);
    await expect(layout.rowGap).toHaveAttribute('aria-invalid', 'false');
    await expect(layout.rowAisle).toHaveCount(0);
    await expect(layout.rowTables).toHaveCount(10);
    await expect(layout.rowCount).toHaveText('10 tables');
    await layout.rowRows.fill('2');
    await layout.rowAisle.fill('abc');
    await expect(aisleError).toHaveText("Type the aisle's width in centimetres, 0 to 1,000.");
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.rowCount).toHaveCount(0);
    await layout.rowRows.fill('1');
    await expect(layout.rowAisle).toHaveCount(0);
    await expect(aisleError).toHaveCount(0);
    await expect(layout.rowTables).toHaveCount(10);

    await layout.rowRows.fill('2');
    await layout.rowAisle.fill('120');
    await expect(aisleError).toHaveCount(0);
    await layout.rowRows.fill('1');
    await expect(layout.rowTables).toHaveCount(10);
    await layout.rowRows.blur();
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 10.');
    const placed = await stored(request, seeded.marketId);
    expect(placed).toHaveLength(10);

    await layout.rowGap.fill('-5');
    await layout.toolSelect.click();
    await expect(layout.rowGap).toBeHidden();
    await layout.clickAt([placed[0].xMm, placed[0].yMm]);
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await layout.selectionRow.click();
    await expect(layout.selectionRowAdd).toBeDisabled();
    await expect(page.getByTestId('layout-selection-row-gap-error')).toHaveText(
      "Row of tables' gap is no length. Type it in centimetres, 0 to 1,000, with Row of tables on.",
    );
    expect(await stored(request, seeded.marketId)).toHaveLength(10);
  });

  test('F and "Flip side" put the tables on the other side of the line, and "Centred on the line" centres them on it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await expect(layout.rowFlip).toHaveCount(0);
    await standBeside(layout);

    await layout.clickAt([3000, 4000]);
    await layout.clickAt([11_000, 4000]);
    const before = (await layout.rowTables.first().boundingBox())!;
    await page.keyboard.press('f');
    await expect(layout.announcement).toHaveText('Tables on the left of the line. 4 tables.');
    const after = (await layout.rowTables.first().boundingBox())!;
    expect(after.y).toBeLessThan(before.y - 5);
    await layout.saved(() => page.keyboard.press('Enter'));
    let tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(4);
    for (const table of tables) expect(Math.abs(table.yMm - 3620)).toBeLessThan(2 * A_PIXEL_MM);

    await layout.rowFlip.click();
    await expect(layout.announcement).toHaveText('Tables on the right of the line.');
    await layout.saved(() => dragAndPlace(layout, page, [3000, 8000], [11_000, 8000]));
    tables = (await stored(request, seeded.marketId)).slice(4);
    expect(tables).toHaveLength(4);
    for (const table of tables) expect(Math.abs(table.yMm - 8380)).toBeLessThan(2 * A_PIXEL_MM);

    await layout.rowCentred.check();
    await expect(layout.rowFlip).toHaveCount(0);
    await layout.saved(() => dragAndPlace(layout, page, [3000, 12_000], [11_000, 12_000]));
    tables = (await stored(request, seeded.marketId)).slice(8);
    expect(tables).toHaveLength(4);
    for (const table of tables) expect(Math.abs(table.yMm - 12_000)).toBeLessThan(2 * A_PIXEL_MM);
  });

  test('a row drawn across a table and a no-table zone leaves them clear', async ({
    authenticatedPage: page,
    request,
  }) => {
    const standing: SeedTable = { section: 'sec-silver', at: [8000, 5380] };
    const stage: SeedZone = { label: 'Stage', box: [14_000, 4000, 2000, 3000] };
    const { layout, seeded } = await open(page, request, [standing], [stage]);

    await layout.saved(() => dragAndPlace(layout, page, [2000, 5000], [24_000, 5000]));
    const all = await storedLayoutTables(request, BACKEND_URL, seeded.marketId);
    const row = all.filter((table) => table.sectionId === 'sec-gold');
    const others = [
      tableCorners({ xMm: 8000, yMm: 5380, rotation: 0 }, SIX_FOOT),
      [
        { xMm: 14_000, yMm: 4000 },
        { xMm: 16_000, yMm: 4000 },
        { xMm: 16_000, yMm: 7000 },
        { xMm: 14_000, yMm: 7000 },
      ],
    ];
    expect(row.length).toBeGreaterThanOrEqual(6);
    for (const table of row) {
      for (const other of others) {
        expect(separation(tableCorners(table, SIX_FOOT), other)).toBeGreaterThanOrEqual(-0.05);
      }
    }
    expect(row.some((table) => table.xMm < 7000)).toBe(true);
    expect(row.some((table) => table.xMm > 9000 && table.xMm < 14_000)).toBe(true);
    expect(row.some((table) => table.xMm > 16_000)).toBe(true);
  });

  test("a placed row is selected, numbered on from its section's tables the way it was drawn, and one Undo takes it whole", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [
      { section: 'sec-gold', at: [5000, 15_000] },
      { section: 'sec-gold', at: [9000, 15_000] },
    ]);

    await standBeside(layout);
    await layout.saved(() => dragAndPlace(layout, page, [22_000, 3000], [2000, 3000]));
    await expect(layout.announcement).toHaveText('Added Gold row 3 to 12.');
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('10 tables selected');
    await expect(layout.selectionCounts).toHaveText('10 in Gold row');
    await expect
      .poll(() => layout.pressedNames())
      .toEqual(
        [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((number) => `Gold row ${number}, Standard 6 ft`),
      );
    const row = (await stored(request, seeded.marketId)).slice(2);
    expect(row.map((table) => table.number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const xs = row.map((table) => table.xMm);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
    for (const table of row) expect(Math.abs(table.yMm - 2620)).toBeLessThan(2 * A_PIXEL_MM);
    const third = await layout.table('Gold row 3, Standard 6 ft').boundingBox();
    const twelfth = await layout.table('Gold row 12, Standard 6 ft').boundingBox();
    expect(third!.x).toBeGreaterThan(twelfth!.x);

    await page.keyboard.press('w');
    await layout.hoverAt([12_000, 9000]);
    await page.keyboard.press('Backspace');
    await expect(layout.tables).toHaveCount(12);
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('10 tables selected');

    await layout.saved(() => layout.undo.click());
    await expect(layout.tables).toHaveCount(2);
    expect(await stored(request, seeded.marketId)).toHaveLength(2);
    await layout.saved(() => layout.redo.click());
    await expect(layout.tables).toHaveCount(12);
  });

  test('a pending path is not the layout: its points are dragged and taken back, Ctrl+Z leaves the layout alone, and Escape or another tool drops it unsaved', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await layout.saved(() => dragAndPlace(layout, page, [2000, 18_000], [9000, 18_000]));
    await expect(layout.tables).toHaveCount(3);

    const saves: string[] = [];
    page.on('request', (sent) => {
      if (sent.url().includes('/floorplans/save-to-market')) saves.push(sent.url());
    });

    await layout.clickAt([3000, 4000]);
    await layout.clickAt([8000, 4000]);
    await layout.clickAt([13_000, 4000]);
    await expect(layout.rowCount).toHaveText('5 tables');

    await layout.drag([13_000, 4000], [20_000, 4000]);
    await expect(layout.rowPoints).toHaveCount(3);
    await expect(layout.rowCount).toHaveText('9 tables');

    await page.keyboard.press('Backspace');
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.announcement).toHaveText('Point 3 taken back. 2 tables.');
    await page.keyboard.press('Control+z');
    await expect(layout.rowPoints).toHaveCount(1);
    await expect(layout.tables).toHaveCount(3);

    await layout.clickAt([8000, 4000]);
    await expect(layout.rowPoints).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText('Row dropped. No table was added.');

    await layout.clickAt([3000, 4000]);
    await layout.clickAt([8000, 4000]);
    await layout.toolSelect.click();
    await layout.toolRow.click();
    await layout.hoverAt([12_000, 9000]);
    await expect(layout.rowPreview).toHaveCount(0);

    expect(saves).toEqual([]);
    expect(await stored(request, seeded.marketId)).toHaveLength(3);

    await layout.saved(() => page.keyboard.press('Control+z'));
    await expect(layout.tables).toHaveCount(0);
  });

  test('the crosshair lays the same row by keys alone, and the live region says each point and the count', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    await layout.tabToTheMap();
    await expect(layout.rowCrosshair).toBeVisible();
    await expect(layout.hint).toContainText('The arrow keys move the crosshair');

    await page.keyboard.press('ArrowUp');
    await expect(layout.announcement).toHaveText('Crosshair at 15.0 m, 11.2 m');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Point 1 at 15.0 m, 11.2 m. No tables yet.');
    for (let press = 0; press < 4; press += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect(layout.announcement).toHaveText('Crosshair at 19.0 m, 11.2 m');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Point 2 at 19.0 m, 11.2 m. 2 tables.');
    for (let press = 0; press < 5; press += 1) await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Point 3 at 19.0 m, 16.2 m. 4 tables.');
    await expect(layout.rowCount).toHaveText('4 tables');

    await page.keyboard.press('Backspace');
    await expect(layout.announcement).toHaveText('Point 3 taken back. 2 tables.');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Point 3 at 19.0 m, 16.2 m. 4 tables.');

    await page.keyboard.press('f');
    await expect(layout.announcement).toHaveText(/^Tables on the left of the line\. \d+ tables\.$/);
    await page.keyboard.press('f');
    await expect(layout.announcement).toHaveText('Tables on the right of the line. 4 tables.');

    await layout.saved(() => page.keyboard.press('Control+Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 4.');
    await expect(layout.tables).toHaveCount(4);
    await expect(layout.table('Gold row 1, Standard 6 ft')).toBeFocused();
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('4 tables selected');
    await page.keyboard.press('w');
    await expect(layout.table('Gold row 1, Standard 6 ft')).toBeFocused();

    const tables = await stored(request, seeded.marketId);
    const expected = [
      [15_915, 11_580, 0],
      [17_745, 11_580, 0],
      [18_620, 12_875, 90],
      [18_620, 14_705, 90],
    ];
    expect(tables).toHaveLength(expected.length);
    tables.forEach((table, index) => {
      expect(table.xMm).toBeCloseTo(expected[index][0], DIGITS_OF_A_PLACE_FOUND_BY_HALVING);
      expect(table.yMm).toBeCloseTo(expected[index][1], DIGITS_OF_A_PLACE_FOUND_BY_HALVING);
      expect(table.rotation).toBe(expected[index][2]);
    });

    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(layout.announcement).toHaveText('Row dropped. No table was added.');
    await expect(layout.rowPoints).toHaveCount(0);
  });

  test("eight clicks round a stage, closed on the first point, place a ring of tables outside it, none overlapping, every gap the same, the seam's too", async ({
    authenticatedPage: page,
    request,
  }) => {
    const centre = [15_000, 11_000] as const;
    const { layout, seeded } = await open(
      page,
      request,
      [],
      [{ label: 'Stage', box: [13_000, 9000, 4000, 4000] }],
    );
    const round = (degrees: number): [number, number] => {
      const turn = (degrees * Math.PI) / 180;
      return [centre[0] + 3000 * Math.cos(turn), centre[1] + 3000 * Math.sin(turn)];
    };
    await standBeside(layout);
    await layout.rowFlip.click();
    await page.keyboard.down('Shift');
    await layout.clickAt(round(0));
    await layout.clickAt(round(45));
    await layout.hoverAt(round(0));
    await expect(layout.rowClose).toHaveCount(0);
    for (const degrees of [90, 135, 180, 225, 270, 315]) await layout.clickAt(round(degrees));
    await expect(layout.rowPoints).toHaveCount(8);

    await layout.hoverAt(round(0));
    await expect(layout.rowClose).toBeVisible();
    await expect(layout.rowCount).toHaveText('10 tables');
    await layout.clickAt(round(0));
    await page.keyboard.up('Shift');
    await expect(layout.announcement).toHaveText('Closed. 10 tables.');
    await expect(layout.rowClose).toHaveCount(0);
    await expect(layout.rowLines).toHaveCount(1);
    await expect(layout.rowTables).toHaveCount(10);
    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();
    await expect(layout.rowSpread).toBeDisabled();
    await layout.clickAt([3000, 3000]);
    await expect(layout.rowPoints).toHaveCount(8);

    await layout.saved(() => layout.clickAt(round(0)));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 10.');
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.tables).toHaveCount(10);
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('10 tables selected');

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(10);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    const fromCentre = (point: { xMm: number; yMm: number }) =>
      Math.hypot(point.xMm - centre[0], point.yMm - centre[1]);
    for (const table of tables) {
      for (const corner of tableCorners(table, SIX_FOOT)) {
        expect(fromCentre(corner)).toBeGreaterThan(3000 - 2 * A_PIXEL_MM);
      }
      expect(fromCentre(table)).toBeGreaterThan(3000 + 380 - 2 * A_PIXEL_MM);
      expect(fromCentre(table)).toBeLessThan(3000 + 380 + 2 * A_PIXEL_MM);
    }
    const gaps = tables.map((table, i) =>
      separation(
        tableCorners(table, SIX_FOOT),
        tableCorners(tables[(i + 1) % tables.length], SIX_FOOT),
      ),
    );
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    const angles = tables.map((table) => {
      const turn = Math.atan2(table.yMm - centre[1], table.xMm - centre[0]);
      return turn < 0 ? turn + 2 * Math.PI : turn;
    });
    expect(angles).toEqual([...angles].sort((a, b) => a - b));

    await layout.saved(() => layout.undo.click());
    await expect(layout.tables).toHaveCount(0);
  });

  test('Rows and Aisle place two rows in one drag, an aisle apart table to table, the first row numbered whole and then the next; and an open row is spread to its ends where asked', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    await expect(layout.rowRows).toHaveValue('1');
    await expect(layout.rowAisle).toHaveCount(0);
    await expect(layout.rowSpread).not.toBeChecked();

    await layout.rowRows.fill('2');
    await expect(layout.rowAisle).toHaveValue('120');
    await layout.saved(() =>
      dragAndPlace(layout, page, [2000, 3000], [22_000, 3000], {
        hold: async () => {
          await expect(layout.rowCount).toHaveText('20 tables');
          await expect(layout.rowTables).toHaveCount(20);
        },
      }),
    );
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 20.');
    let tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(20);
    const first = tables.slice(0, 10);
    const second = tables.slice(10);
    for (const step of steps(first)) expect(step).toBeCloseTo(1830, 1);
    for (const step of steps(second)) expect(step).toBeCloseTo(1830, 1);
    second.forEach((table, i) => {
      expect(table.xMm).toBeCloseTo(first[i].xMm, 1);
      expect(table.yMm - first[i].yMm).toBeCloseTo(760 + 1200, 1);
    });
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);

    await layout.rowAisle.fill('200');
    await layout.rowFlip.click();
    await layout.saved(() => dragAndPlace(layout, page, [2000, 16_000], [22_000, 16_000]));
    await expect(layout.announcement).toHaveText('Added Gold row 21 to 40.');
    tables = (await stored(request, seeded.marketId)).slice(20);
    tables.slice(10).forEach((table, i) => {
      expect(table.yMm - tables[i].yMm).toBeCloseTo(-(760 + 2000), 1);
    });

    await layout.rowRows.fill('1');
    await layout.rowFlip.click();
    await layout.rowSpread.check();
    await layout.saved(() => dragAndPlace(layout, page, [2000, 20_000], [22_000, 20_000]));
    await expect(layout.announcement).toHaveText('Added Gold row 41 to 50.');
    tables = (await stored(request, seeded.marketId)).slice(40);
    expect(tables).toHaveLength(10);
    const length = tables[9].xMm - tables[0].xMm + 1830;
    expect(Math.abs(length - 20_000)).toBeLessThan(4 * A_PIXEL_MM);
    const apart = steps(tables);
    expect(Math.max(...apart) - Math.min(...apart)).toBeLessThan(0.1);
    expect(apart[0]).toBeGreaterThan(1830 + 100);
  });

  test('the crosshair closes a shape with C, the live region saying what it holds, and Enter places the ring', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    await layout.tabToTheMap();
    await expect(layout.rowCrosshair).toBeVisible();
    await expect(layout.hint).toContainText('C closes a shape');

    const move = async (acrossDm: number, downDm: number) => {
      for (const [by, back, on] of [
        [acrossDm, 'ArrowLeft', 'ArrowRight'],
        [downDm, 'ArrowUp', 'ArrowDown'],
      ] as const) {
        const key = by < 0 ? back : on;
        const metres = Math.floor(Math.abs(by) / 10);
        for (let press = 0; press < metres; press += 1) await page.keyboard.press(`Shift+${key}`);
        for (let press = 0; press < Math.abs(by) % 10; press += 1) await page.keyboard.press(key);
      }
    };
    const points = [
      [28, 12],
      [12, 28],
      [-12, 28],
      [-28, 12],
      [-28, -12],
      [-12, -28],
      [12, -28],
      [28, -12],
    ];
    await move(points[0][0], points[0][1]);
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Point 1 at 17.8 m, 12.5 m. No tables yet.');
    await page.keyboard.press('c');
    await expect(layout.announcement).toHaveText('A shape takes three points or more.');
    for (let i = 1; i < points.length; i += 1) {
      await move(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      await page.keyboard.press('Enter');
    }
    await expect(layout.rowPoints).toHaveCount(8);
    await expect(layout.announcement).toHaveText(/^Point 8 at 17\.8 m, 10\.1 m\. \d+ tables\.$/);
    await page.keyboard.press('f');
    await expect(layout.announcement).toHaveText(/^Tables on the left of the line\. \d+ tables\.$/);

    await page.keyboard.press('c');
    await expect(layout.announcement).toHaveText('Closed. 10 tables.');
    await expect(layout.rowTables).toHaveCount(10);
    await expect(layout.rowLines).toHaveCount(1);

    await page.keyboard.press('Backspace');
    await expect(layout.announcement).toHaveText(/^Opened again\. \d+ tables\.$/);
    await expect(layout.rowPoints).toHaveCount(8);
    await page.keyboard.press('c');
    await expect(layout.announcement).toHaveText('Closed. 10 tables.');

    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 10.');
    await expect(layout.tables).toHaveCount(10);
    await expect(layout.table('Gold row 1, Standard 6 ft')).toBeFocused();

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(10);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    const radius = Math.hypot(2800, 1200);
    for (const table of tables) {
      const away = (point: { xMm: number; yMm: number }) =>
        Math.hypot(point.xMm - 15_000, point.yMm - 11_300);
      for (const corner of tableCorners(table, SIX_FOOT)) {
        expect(away(corner)).toBeGreaterThan(radius - 1);
      }
      expect(Math.abs(away(table) - (radius + 380))).toBeLessThan(2);
    }
    const gaps = tables.map((table, i) =>
      separation(
        tableCorners(table, SIX_FOOT),
        tableCorners(tables[(i + 1) % tables.length], SIX_FOOT),
      ),
    );
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
  });

  test('"Row of N…" in the selection card goes on along the selected table\'s line', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [
      { section: 'sec-gold', at: [5000, 5000] },
    ]);
    await layout.toolSelect.click();
    await layout.clickAt([5000, 5000]);
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await layout.selectionRow.click();
    await layout.selectionRowCount.fill('3');
    await layout.saved(() => layout.selectionRowAdd.click());
    await expect(layout.announcement).toHaveText('Added Gold row 2 to 4.');
    const tables = await stored(request, seeded.marketId);
    expect(tables.map((table) => [table.xMm, table.yMm, table.rotation])).toEqual([
      [5000, 5000, 0],
      [6830, 5000, 0],
      [8660, 5000, 0],
      [10_490, 5000, 0],
    ]);
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await expect(layout.selectionRowAdd).toBeFocused();
  });
});

function boxOf(table: StoredLayoutTable) {
  const turned = table.rotation === 90;
  const halfWidth = (turned ? SIX_FOOT.depthMm : SIX_FOOT.widthMm) / 2;
  const halfDepth = (turned ? SIX_FOOT.widthMm : SIX_FOOT.depthMm) / 2;
  return {
    left: table.xMm - halfWidth,
    right: table.xMm + halfWidth,
    top: table.yMm - halfDepth,
    bottom: table.yMm + halfDepth,
  };
}

function rowsOf(tables: StoredLayoutTable[]): StoredLayoutTable[][] {
  const rows = new Map<number, StoredLayoutTable[]>();
  for (const table of tables) {
    const row = Math.round(table.yMm);
    rows.set(row, [...(rows.get(row) ?? []), table]);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row.sort((a, b) => a.xMm - b.xMm));
}

const PLACE_TABLES = '**/floorplans/place-tables';

function alongArc(
  centre: readonly [number, number],
  radius: number,
  fromDegrees: number,
  toDegrees: number,
  count: number,
): [number, number][] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const turn = ((fromDegrees + ((toDegrees - fromDegrees) * i) / count) * Math.PI) / 180;
    return [centre[0] + radius * Math.cos(turn), centre[1] + radius * Math.sin(turn)];
  });
}

const HINT_NOTHING_PENDING =
  "Click along a wall. A sharp turn makes a corner. Or drag to draw the row's line, straight or " +
  'curved, to adjust; Enter places it.';
const HINT_STROKE_IN_HAND =
  'Let go to finish the line. Hold Shift for a straight row, or come back to where you began to ' +
  'close a loop.';
const HINT_CLICKED_PATH =
  'Click along a wall: each line holds to 15° steps, any angle with Shift. Double-click or press ' +
  'Enter to place the row, or click the first point to close a shape.';
const HINT_DRAWN_PATH =
  'Drag a point to adjust the line. Enter places the row; Escape or a right-click drops it, and ' +
  'Backspace takes its last point back.';

test.describe('A row is drawn by hand', () => {
  const centre = [9000, 8000] as const;
  const quarter = () => alongArc(centre, 5000, 0, 90, 40);
  const fromCentre = (point: { xMm: number; yMm: number }) =>
    Math.hypot(point.xMm - centre[0], point.yMm - centre[1]);
  const linePlaces = async (layout: LayoutPage) =>
    ((await layout.rowLines.first().getAttribute('points')) ?? '').trim().split(/\s+/).length;
  const saves = (page: Page) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/floorplans/save-to-market')) sent.push(request.url());
    });
    return sent;
  };

  test('a drag bowed 8 px over about 400 px is still a straight row, which waits for Enter', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    const { scale } = await layout.onScreen([0, 0]);
    const tablesLong = Math.min(
      Math.floor(400 / scale / SIX_FOOT.widthMm),
      MOST_TABLES_INSIDE_THE_HALL,
    );
    const chord = (tablesLong + SPARE_TABLE_THAT_ABSORBS_A_PIXEL) * SIX_FOOT.widthMm;
    const bow = 8 / scale;
    const places = Array.from({ length: 41 }, (_, i): [number, number] => {
      const t = i / 40;
      return [4000 + chord * t, 6000 + 4 * bow * t * (1 - t)];
    });
    const count = Math.floor(chord / SIX_FOOT.widthMm);

    await layout.drawThrough(places, {
      hold: async () => {
        await expect(layout.rowCount).toHaveText(`${count} tables`);
        expect(await linePlaces(layout)).toBe(2);
        await expect(layout.rowPoints).toHaveCount(0);
      },
    });
    await expect(layout.announcement).toHaveText(`Line drawn. ${count} tables. Enter places it.`);
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);
    await expect(layout.tables).toHaveCount(0);
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText(`Added Gold row 1 to ${count}.`);

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(count);
    expect(new Set(tables.map((table) => table.rotation))).toEqual(new Set([0]));
    for (const step of steps(tables)) expect(step).toBeCloseTo(1830, 1);
    for (const table of tables) expect(Math.abs(table.yMm - 6000)).toBeLessThan(2 * A_PIXEL_MM);
  });

  test('a drag along a quarter of a 5 m circle waits as a path of three points with its count, stores nothing, and Enter places a row beside the circle that one Undo removes', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    const sent = saves(page);
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);

    const places = quarter();
    await layout.drawThrough(places, {
      hold: async () => {
        await expect(layout.hint).toHaveText(HINT_STROKE_IN_HAND);
        await expect(layout.rowCount).toHaveText('3 tables');
        await expect(layout.rowTables).toHaveCount(3);
        await expect(layout.rowPoints).toHaveCount(0);
        await expect(layout.rowClose).toHaveCount(0);
        expect(await linePlaces(layout)).toBeGreaterThan(20);
      },
    });

    await expect(layout.rowPoints).toHaveCount(3);
    await expect(layout.announcement).toHaveText(
      'Curve drawn through 3 points. 3 tables. Enter places it.',
    );
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);
    await expect(layout.rowCount).toHaveText('3 tables');
    await expect(layout.rowTables).toHaveCount(3);
    const end = await layout.onScreen(places.at(-1)!);
    const chip = (await layout.rowCount.boundingBox())!;
    expect(Math.abs(chip.x - end.x)).toBeLessThan(40);
    expect(Math.abs(chip.y - end.y)).toBeLessThan(40);

    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();
    expect(sent).toEqual([]);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);

    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 3.');
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('3 tables selected');

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(3);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    for (const table of tables) {
      for (const corner of tableCorners(table, SIX_FOOT)) {
        expect(fromCentre(corner)).toBeLessThan(5000 + 200);
      }
      expect(fromCentre(table)).toBeLessThan(5000 - 300);
      expect(fromCentre(table)).toBeGreaterThan(5000 - 760 - 200);
    }
    const angles = tables.map((table) => Math.atan2(table.yMm - centre[1], table.xMm - centre[0]));
    expect(angles).toEqual([...angles].sort((a, b) => a - b));

    await layout.saved(() => layout.undo.click());
    await expect(layout.tables).toHaveCount(0);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
  });

  test('a line being drawn by hand is dropped when another tool is chosen under it, and the zoom keys hold still under the drag', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    const sent = saves(page);

    const from = await layout.onScreen([4000, 6000]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const [x, y] of [
      [7000, 9000],
      [11_000, 11_000],
      [15_000, 11_000],
    ] as const) {
      const at = await layout.onScreen([x, y]);
      await page.mouse.move(at.x, at.y, { steps: 4 });
    }
    await expect(layout.rowTables.first()).toBeVisible();

    const zoom = await layout.zoom.textContent();
    await page.keyboard.press('+');
    await page.keyboard.press('0');
    await expect(layout.zoom).toHaveText(zoom!);

    await layout.toolSelect.focus();
    await page.keyboard.press('Enter');
    await expect(layout.toolSelect).toHaveAttribute('aria-pressed', 'true');
    const later = await layout.onScreen([19_000, 9000]);
    await page.mouse.move(later.x, later.y, { steps: 4 });
    await page.mouse.up();
    await expect(layout.rowTables).toHaveCount(0);

    await layout.toolRow.click();
    await layout.hoverAt([22_000, 16_000]);
    await expect(layout.rowPoints).toHaveCount(0);
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.tables).toHaveCount(0);
    expect(sent).toEqual([]);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
  });

  test('a drawn path is adjusted by its points alone: a point dragged moves the row, the floor adds nothing, Backspace takes its last point, and at one point it is a clicked path again; Escape drops it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    const sent = saves(page);
    await layout.drawThrough(quarter());
    await expect(layout.rowPoints).toHaveCount(3);
    const tablesShown = () =>
      layout.rowTables.evaluateAll((all) => all.map((one) => one.getAttribute('transform')));
    const before = await tablesShown();

    await layout.clickAt([20_000, 16_000]);
    await layout.drag([20_000, 16_000], [24_000, 18_000]);
    await layout.hoverAt([22_000, 5000]);
    await expect(layout.rowPoints).toHaveCount(3);
    expect(await tablesShown()).toEqual(before);
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);

    const { scale } = await layout.onScreen([0, 0]);
    const middle = (await layout.rowPoints.nth(1).boundingBox())!;
    const from = { x: middle.x + middle.width / 2, y: middle.y + middle.height / 2 };
    const by = (1000 * scale) / Math.SQRT2;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by / 2, from.y + by / 2);
    await page.mouse.move(from.x + by, from.y + by);
    await page.mouse.up();
    await expect(layout.rowPoints).toHaveCount(3);
    const moved = (await layout.rowPoints.nth(1).boundingBox())!;
    expect(Math.abs(moved.x + moved.width / 2 - (from.x + by))).toBeLessThan(2);
    expect(Math.abs(moved.y + moved.height / 2 - (from.y + by))).toBeLessThan(2);
    expect(await tablesShown()).not.toEqual(before);
    await expect(layout.rowTables.first()).toBeVisible();

    const first = (await layout.rowPoints.first().boundingBox())!;
    const press = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
    await page.mouse.move(press.x + 3, press.y, { steps: 2 });
    await page.mouse.move(press.x, press.y);
    await expect(layout.rowClose).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(press.x + 10, press.y - 10);
    await page.mouse.move(press.x + 20, press.y - 20);
    await expect(layout.rowClose).toHaveCount(0);
    await page.mouse.up();
    await expect(layout.rowPoints).toHaveCount(3);
    await layout.hoverAt([22_000, 5000]);
    await expect(layout.rowClose).toHaveCount(0);

    await page.keyboard.press('Backspace');
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.announcement).toHaveText(/^Point 3 taken back\. /);
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);
    await page.keyboard.press('Backspace');
    await expect(layout.rowPoints).toHaveCount(1);

    await expect(layout.hint).toHaveText(HINT_CLICKED_PATH);
    await layout.hoverAt([20_000, 8000]);
    await expect(layout.rowCount).toHaveText(/^0 tables \(\d+ with a point here\)$/);
    await expect(layout.rowGhosts.first()).toBeVisible();
    await layout.clickAt([20_000, 8000]);
    await expect(layout.rowPoints).toHaveCount(2);

    await page.keyboard.press('Escape');
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText('Row dropped. No table was added.');
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);

    await layout.drawThrough(quarter());
    await expect(layout.rowPoints).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.tables).toHaveCount(0);
    expect(sent).toEqual([]);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
  });

  test('Shift held through a curved drag places a straight row from the press to the release, and Shift pressed or let go mid-drag changes what is shown with no move of the pointer', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await standBeside(layout);
    const places = quarter();

    await layout.drawThrough(places, {
      hold: async () => {
        expect(await linePlaces(layout)).toBeGreaterThan(20);
        await page.keyboard.down('Shift');
        await expect.poll(() => linePlaces(layout)).toBe(2);
        await page.keyboard.up('Shift');
        await expect.poll(() => linePlaces(layout)).toBeGreaterThan(20);
        await page.keyboard.press('Escape');
        await expect(layout.rowPreview).toHaveCount(0);
      },
    });
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();

    await layout.drawThrough(places, {
      key: 'Shift',
      hold: async () => {
        expect(await linePlaces(layout)).toBe(2);
        await expect(layout.rowCount).toHaveText('3 tables');
      },
    });
    await expect(layout.announcement).toHaveText('Line drawn. 3 tables. Enter places it.');
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 3.');
    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(3);
    expect(new Set(tables.map((table) => table.rotation))).toEqual(new Set([315]));
    for (const step of steps(tables)) expect(step).toBeCloseTo(1830, 1);
    for (const table of tables) {
      const off = Math.abs(table.xMm + table.yMm - 22_000) / Math.SQRT2;
      expect(Math.abs(off - 380)).toBeLessThan(2 * A_PIXEL_MM);
    }
  });

  test("a ring drawn round a no-table zone and let go on its start closes into a loop of eight points, its start ringed while the button is down, and Enter places tables round it, every gap the same, the seam's too", async ({
    authenticatedPage: page,
    request,
  }) => {
    const stage = [15_000, 11_000] as const;
    const { layout, seeded } = await open(
      page,
      request,
      [],
      [{ label: 'Stage', box: [13_000, 9000, 4000, 4000] }],
    );
    await standBeside(layout);
    await layout.rowFlip.click();
    const ring = alongArc(stage, 4000, 0, 360, 72);

    await layout.drawThrough(ring, {
      hold: async () => {
        await expect(layout.rowClose).toBeVisible();
        await expect(layout.rowPoints).toHaveCount(0);
        await expect(layout.rowCount).toHaveText('13 tables');
      },
    });
    await expect(layout.rowPoints).toHaveCount(8);
    await expect(layout.rowClose).toHaveCount(0);
    await expect(layout.rowLines).toHaveCount(1);
    await expect(layout.announcement).toHaveText(
      'Loop drawn through 8 points. 13 tables. Enter places it.',
    );
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);
    await expect(layout.rowSpread).toBeDisabled();
    await expect(layout.tables).toHaveCount(0);

    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 13.');
    await expect(layout.tables).toHaveCount(13);

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(13);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    const fromStage = (point: { xMm: number; yMm: number }) =>
      Math.hypot(point.xMm - stage[0], point.yMm - stage[1]);
    for (const table of tables) {
      for (const corner of tableCorners(table, SIX_FOOT)) {
        expect(fromStage(corner)).toBeGreaterThan(4000 - 300);
      }
      expect(fromStage(table)).toBeLessThan(4000 + 380 + 200);
    }
    const gaps = tables.map((table, i) =>
      separation(
        tableCorners(table, SIX_FOOT),
        tableCorners(tables[(i + 1) % tables.length], SIX_FOOT),
      ),
    );
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
  });

  test('a line cut short by a second finger, or by a touch the browser cancels, places nothing and leaves nothing pending', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    const sent = saves(page);
    const places = await Promise.all(quarter().map((place) => layout.onScreen(place)));
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
      points: { x: number; y: number; id: number }[],
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const finger = (at: { x: number; y: number }) => ({ x: at.x, y: at.y, id: 0 });

    await touch('touchStart', [finger(places[0])]);
    for (const at of places.slice(1)) await touch('touchMove', [finger(at)]);
    await expect(layout.rowCount).toHaveText('3 tables');
    await expect(layout.hint).toHaveText(HINT_STROKE_IN_HAND);
    const last = places.at(-1)!;
    await touch('touchStart', [finger(last), { x: last.x + 80, y: last.y - 60, id: 1 }]);
    await expect(layout.rowPreview).toHaveCount(0);
    await touch('touchEnd', []);
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);

    await touch('touchStart', [finger(places[0])]);
    for (const at of places.slice(1)) await touch('touchMove', [finger(at)]);
    await expect(layout.rowCount).toHaveText('3 tables');
    await touch('touchCancel', []);
    await expect(layout.rowPreview).toHaveCount(0);
    await cdp.detach();

    await expect(layout.tables).toHaveCount(0);
    await expect(layout.undo).toBeDisabled();
    expect(sent).toEqual([]);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
  });

  test('the hint says each of the four ways the tool stands', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout } = await open(page, request);
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);
    await layout.clickAt([3000, 4000]);
    await expect(layout.hint).toHaveText(HINT_CLICKED_PATH);
    await page.keyboard.press('Escape');
    await expect(layout.hint).toHaveText(HINT_NOTHING_PENDING);
    await layout.drawThrough(quarter(), {
      hold: async () => {
        await expect(layout.hint).toHaveText(HINT_STROKE_IN_HAND);
      },
    });
    await expect(layout.hint).toHaveText(HINT_DRAWN_PATH);
    await layout.tabToTheMap();
    await expect(layout.hint).toContainText('The arrow keys move the crosshair');
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 3.');
    await expect(layout.tables).toHaveCount(3);
  });
});

test.describe('Areas fill a hall', () => {
  test('a box dragged over empty floor and asked for 30 is filled with 30, in rows touching with the aisle between them, numbered as read, and one Undo takes them all', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');
    await expect(layout.hint).toContainText('Drag a box over the floor to fill.');

    await layout.drag([2000, 3000], [22_000, 15_000], {
      hold: async () => {
        await expect(layout.fillArea).toBeVisible();
      },
    });
    await expect(layout.fillDialog).toBeVisible();
    await expect(layout.fillAreaText).toHaveText(
      /^Area: A box (19\.9|20\.0|20\.1) m by (11\.9|12\.0|12\.1) m$/,
    );
    await expect(layout.fillSection).toHaveValue('sec-gold');
    await expect(layout.fillCount).toHaveValue('30');
    await expect(layout.fillDirection).toHaveValue('across');
    await expect(layout.fillAisle).toHaveValue('120');
    await expect(layout.fillInView).not.toBeChecked();

    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(PLACE_TABLES, async (route) => {
      await held;
      await route.continue();
    });
    await layout.fillSubmit.click();
    await expect(layout.fillSubmit).toHaveText('Placing…');
    await expect(layout.fillSubmit).toBeDisabled();
    await expect(layout.fillCancel).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(layout.fillDialog).toBeVisible();
    await layout.saved(async () => {
      release();
      await expect(layout.fillDialog).toBeHidden();
    });
    await page.unroute(PLACE_TABLES);

    await expect(layout.status).toHaveText('Placed 30.');
    await expect(layout.announcement).toHaveText('Placed 30.');
    await expect(layout.tables).toHaveCount(30);
    await expect(layout.fillPreview).toHaveCount(0);
    await page.keyboard.press('v');
    await expect(layout.selectionTitle).toHaveText('30 tables selected');

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(30);
    expect(tables.map((table) => table.number)).toEqual(
      Array.from({ length: 30 }, (_, i) => i + 1),
    );
    expect(new Set(tables.map((table) => table.sectionId))).toEqual(new Set(['sec-gold']));
    expect(new Set(tables.map((table) => table.rotation))).toEqual(new Set([0]));
    for (const table of tables) {
      const box = boxOf(table);
      expect(box.left).toBeGreaterThanOrEqual(2000 - 2 * A_PIXEL_MM);
      expect(box.right).toBeLessThanOrEqual(22_000 + 2 * A_PIXEL_MM);
      expect(box.top).toBeGreaterThanOrEqual(3000 - 2 * A_PIXEL_MM);
      expect(box.bottom).toBeLessThanOrEqual(15_000 + 2 * A_PIXEL_MM);
    }
    const rows = rowsOf(tables);
    expect(rows.map((row) => row.length)).toEqual([10, 10, 10]);
    rows.forEach((row, at) => {
      expect(row.map((table) => table.number)).toEqual(
        Array.from({ length: 10 }, (_, i) => at * 10 + i + 1),
      );
      for (const step of steps(row)) expect(step).toBeCloseTo(1830, 1);
    });
    expect(rows[1][0].yMm - rows[0][0].yMm).toBeCloseTo(760 + 1200, 1);
    expect(rows[2][0].yMm - rows[1][0].yMm).toBeCloseTo(760 + 1200, 1);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);

    await layout.saved(() => layout.undo.click());
    await expect(layout.tables).toHaveCount(0);
    await expect(layout.status).toHaveCount(0);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
    await layout.saved(() => layout.redo.click());
    await expect(layout.tables).toHaveCount(30);
  });

  test('"As many as fit" fills the box, in rows down the page where asked, and a box too small for what was asked says how many fitted', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');

    await layout.drag([2000, 3000], [8000, 15_000]);
    await layout.fillFitChoice.check();
    await expect(layout.fillCount).toBeDisabled();
    await layout.fillDirection.selectOption('down');
    await layout.saved(() => layout.fillSubmit.click());
    await expect(layout.status).toHaveText('Placed 18.');
    let tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(18);
    expect(new Set(tables.map((table) => table.rotation))).toEqual(new Set([90]));
    expect(new Set(tables.map((table) => Math.round(table.xMm - tables[0].xMm)))).toEqual(
      new Set([0, 1960, 3920]),
    );
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);

    await layout.drag([12_000, 3000], [24_000, 9000]);
    await expect(layout.fillFitChoice).toBeChecked();
    await expect(layout.fillDirection).toHaveValue('down');
    await layout.fillCountChoice.check();
    await layout.fillDirection.selectOption('across');
    await layout.saved(() => layout.fillSubmit.click());
    await expect(layout.status).toHaveText('Placed 18 of 30; the rest did not fit.');
    await expect(layout.announcement).toHaveText('Placed 18 of 30; the rest did not fit.');
    tables = (await stored(request, seeded.marketId)).slice(18);
    expect(tables.map((table) => table.number)).toEqual(
      Array.from({ length: 18 }, (_, i) => i + 19),
    );
    expect(rowsOf(tables).map((row) => row.length)).toEqual([6, 6, 6]);

    await layout.drag([26_000, 18_000], [27_000, 18_500]);
    await layout.fillSubmit.click();
    await expect(layout.fillDialog).toBeHidden();
    await expect(layout.status).toHaveText('No table fits in that area.');
    await expect(layout.tables).toHaveCount(36);

    await layout.saved(() => layout.undo.click());
    await expect(layout.status).toHaveCount(0);
    await layout.drag([12_000, 14_000], [24_000, 14_000]);
    await expect(layout.status).toHaveText('No table fits in that area.');
    await expect(layout.fillDialog).toBeHidden();
    await expect(layout.fillPreview).toHaveCount(0);
  });

  test('no table is placed on a no-table zone or within the aisle of a table that stands, and the rows go on past both', async ({
    authenticatedPage: page,
    request,
  }) => {
    const standing: SeedTable = { section: 'sec-silver', at: [9000, 4380], rotation: 30 };
    const stage: SeedZone = { label: 'Stage', box: [15_000, 2000, 2000, 9000] };
    const { layout, seeded } = await open(page, request, [standing], [stage], 'fill');

    await layout.drag([2000, 3000], [24_000, 10_000]);
    await layout.fillFitChoice.check();
    await layout.saved(() => layout.fillSubmit.click());
    await expect(layout.status).toHaveText(/^Placed \d+\.$/);

    const all = await storedLayoutTables(request, BACKEND_URL, seeded.marketId);
    const filled = all.filter((table) => table.sectionId === 'sec-gold');
    expect(filled.length).toBeGreaterThan(15);
    const table = tableCorners({ xMm: 9000, yMm: 4380, rotation: 30 }, SIX_FOOT);
    const zone = [
      { xMm: 15_000, yMm: 2000 },
      { xMm: 17_000, yMm: 2000 },
      { xMm: 17_000, yMm: 11_000 },
      { xMm: 15_000, yMm: 11_000 },
    ];
    for (const one of filled) {
      const corners = tableCorners(one, SIX_FOOT);
      expect(separation(corners, table)).toBeGreaterThanOrEqual(1200 - 0.05);
      expect(separation(corners, zone)).toBeGreaterThanOrEqual(-0.05);
    }
    expect(filled.some((one) => one.xMm < 15_000)).toBe(true);
    const past = filled.filter((one) => one.xMm > 17_000);
    expect(past.length).toBeGreaterThan(0);
    expect(Math.min(...past.map((one) => boxOf(one).left))).toBeCloseTo(17_000, 1);
    expect(leastSeparation(filled)).toBeGreaterThanOrEqual(-0.05);
  });

  test('an L-shaped area, its corners clicked and closed on the first, is filled only inside the L', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');
    const corners: [number, number][] = [
      [2000, 2000],
      [14_000, 2000],
      [14_000, 6000],
      [6000, 6000],
      [6000, 14_000],
      [2000, 14_000],
    ];

    for (const corner of corners) await layout.clickAt(corner);
    await expect(layout.fillPoints).toHaveCount(6);
    await expect(layout.undo).toBeDisabled();
    await layout.hoverAt(corners[0]);
    await expect(layout.fillClose).toBeVisible();
    await layout.clickAt(corners[0]);

    await expect(layout.fillDialog).toBeVisible();
    await expect(layout.fillAreaText).toHaveText('Area: A shape of 6 corners');
    await layout.fillFitChoice.check();
    await layout.saved(() => layout.fillSubmit.click());
    await expect(layout.status).toHaveText('Placed 20.');

    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(20);
    const slack = 2 * A_PIXEL_MM;
    for (const table of tables) {
      const box = boxOf(table);
      expect(box.left).toBeGreaterThanOrEqual(2000 - slack);
      expect(box.top).toBeGreaterThanOrEqual(2000 - slack);
      expect(box.bottom).toBeLessThanOrEqual(14_000 + slack);
      const inTheTop = box.bottom <= 6000 + slack && box.right <= 14_000 + slack;
      const inTheArm = box.right <= 6000 + slack;
      expect(inTheTop || inTheArm, `table ${table.number} at ${table.xMm}, ${table.yMm}`).toBe(
        true,
      );
    }
    expect(rowsOf(tables).map((row) => row.length)).toEqual([6, 6, 2, 2, 2, 2]);
  });

  test('a shape whose sides cross cannot be closed, by pointer or by Enter, until a corner is moved; given up in the dialog it is its corners again, and Escape drops it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');
    const crosses =
      "This shape's sides cross. Move a corner, or take one back, so that they do not.";

    for (const corner of [
      [4000, 4000],
      [16_000, 4000],
      [4000, 12_000],
      [16_000, 12_000],
    ] as [number, number][]) {
      await layout.clickAt(corner);
    }
    await expect(layout.fillLine).toHaveAttribute('data-crosses', '');
    await layout.hoverAt([4000, 4000]);
    await expect(layout.fillClose).toHaveCount(0);
    await layout.clickAt([4000, 4000]);
    await expect(layout.status).toHaveText(crosses);
    await expect(layout.announcement).toHaveText(crosses);
    await expect(layout.fillDialog).toBeHidden();
    await layout.hoverAt([10_000, 16_000]);
    await page.keyboard.press('Enter');
    await expect(layout.fillDialog).toBeHidden();
    await expect(layout.fillPoints).toHaveCount(4);

    await layout.drag([16_000, 12_000], [16_000, 14_000]);
    await layout.drag([4000, 12_000], [16_000, 11_000]);
    await layout.drag([16_000, 14_000], [4000, 12_000]);
    await expect(layout.fillLine).not.toHaveAttribute('data-crosses', '');
    await expect(layout.status).toHaveCount(0);
    await layout.hoverAt([10_000, 16_000]);
    await page.keyboard.press('Enter');
    await expect(layout.fillDialog).toBeVisible();
    await expect(layout.fillAreaText).toHaveText('Area: A shape of 4 corners');

    await layout.fillCancel.click();
    await expect(layout.fillDialog).toBeHidden();
    await expect(layout.fillPoints).toHaveCount(4);
    await layout.hoverAt([10_000, 16_000]);
    await page.keyboard.press('Backspace');
    await expect(layout.fillPoints).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(layout.fillPreview).toHaveCount(0);
    await expect(layout.status).toHaveText('Area dropped. No table was added.');
    await expect(layout.tables).toHaveCount(0);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);

    const refused = await request.post(`${BACKEND_URL}/floorplans/place-tables`, {
      data: {
        market_id: seeded.marketId,
        walls: [],
        obstacles: [],
        table_types: [{ id: 'six', name: 'Six', width_mm: 1830, height_mm: 760, max_capacity: 1 }],
        counts: { six: 5 },
        scale_px_per_mm: 0.05,
        room_mm: { width_mm: 30_000, height_mm: 22_500 },
        area_polygon_mm: [
          [4000, 4000],
          [16_000, 4000],
          [4000, 12_000],
          [16_000, 12_000],
        ],
      },
    });
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toEqual({
      error: 'An area is drawn with 3 to 50 corners that do not cross.',
    });
  });

  test('the crosshair lays an area\'s corners by keys alone and Ctrl+Enter closes it; "Fill what is in view" fills what the map shows with nothing drawn', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');

    await layout.tabToTheMap();
    await expect(layout.fillCrosshair).toBeVisible();
    await expect(layout.hint).toContainText('Enter lays a corner of the area');
    await page.keyboard.press('Control+Enter');
    await expect(layout.status).toHaveText('An area takes three corners or more.');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Corner 1 at 15.0 m, 11.3 m.');
    for (let press = 0; press < 8; press += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect(layout.announcement).toHaveText('Crosshair at 23.0 m, 11.3 m');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Corner 2 at 23.0 m, 11.3 m.');
    for (let press = 0; press < 5; press += 1) await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Corner 4 at 22.9 m, 16.3 m.');
    await page.keyboard.press('Backspace');
    await expect(layout.announcement).toHaveText('Corner 4 taken back.');
    await expect(layout.fillPoints).toHaveCount(3);
    await expect(layout.undo).toBeDisabled();

    await page.keyboard.press('Control+Enter');
    await expect(layout.fillDialog).toBeVisible();
    await expect(layout.fillAreaText).toHaveText('Area: A shape of 3 corners');
    await expect(layout.fillSection).toBeFocused();
    await layout.fillCount.fill('3');
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.fillDialog).toBeHidden();
    await expect(layout.announcement).toHaveText('Placed 3.');
    let tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(3);
    for (const table of tables) {
      expect(table.yMm).toBeCloseTo(11_300 + 380, 1);
      expect(boxOf(table).right).toBeLessThanOrEqual(23_000 + 0.05);
      expect(boxOf(table).left).toBeGreaterThanOrEqual(15_000 + (760 / 5000) * 8000 - 0.05);
    }

    await layout.fillView.focus();
    await page.keyboard.press('Enter');
    await expect(layout.fillDialog).toBeVisible();
    await expect(layout.fillAreaText).toHaveText('Area: What is in view');
    await expect(layout.fillInView).toBeChecked();
    await expect(layout.fillInView).toBeDisabled();
    await layout.fillFitChoice.check();
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.status).toHaveText(/^Placed \d+\.$/);
    await expect(layout.fillView).toBeFocused();
    tables = await stored(request, seeded.marketId);
    expect(tables.length).toBeGreaterThan(100);
    expect(leastSeparation(tables)).toBeGreaterThanOrEqual(-0.05);
    for (const table of tables) {
      const box = boxOf(table);
      expect(box.left).toBeGreaterThanOrEqual(-0.05);
      expect(box.top).toBeGreaterThanOrEqual(-0.05);
      expect(box.right).toBeLessThanOrEqual(30_000 + 0.05);
      expect(box.bottom).toBeLessThanOrEqual(22_500 + 0.05);
    }
  });
});

async function storedPlan(request: APIRequestContext, marketId: string) {
  const read = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  expect(read.ok()).toBe(true);
  const { market } = (await read.json()) as {
    market: {
      setupObject: {
        tableTypes: { id: string; name: string; widthMm: number; depthMm: number }[];
        floorplans: {
          imageGridfsId: string;
          imageWidth: number;
          scalePxPerUnit: number;
          zones: {
            label: string;
            xMm: number;
            yMm: number;
            widthMm: number;
            depthMm: number;
            rotation?: number;
          }[];
          tables: StoredLayoutTable[];
        }[];
      };
    };
  };
  return market.setupObject;
}

async function lineThrough(layout: LayoutPage): Promise<{ xMm: number; yMm: number }[]> {
  const points = (await layout.rowLines.first().getAttribute('points')) ?? '';
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { xMm: x, yMm: y };
    });
}

interface ShownPose {
  xMm: number;
  yMm: number;
  rotation: number;
}
async function shownAt(drawn: Locator): Promise<ShownPose[]> {
  const transforms = await drawn.evaluateAll((all) =>
    all.map((one) => one.getAttribute('transform') ?? ''),
  );
  return transforms.map((transform) => {
    const [, x, y, rotation] = transform.match(
      /translate\(([-\d.e]+) ([-\d.e]+)\) rotate\(([-\d.e]+)\)/,
    )!;
    return { xMm: Number(x), yMm: Number(y), rotation: Number(rotation) };
  });
}

const angleOf = (from: { xMm: number; yMm: number }, to: { xMm: number; yMm: number }) =>
  (Math.atan2(to.yMm - from.yMm, to.xMm - from.xMm) * 180) / Math.PI;

const floorBetween = (tables: StoredLayoutTable[]) =>
  tables.slice(1).map((table, i) => table.xMm - tables[i].xMm - SIX_FOOT.widthMm);

test.describe('Rows and areas in groups, steps and a right-click', () => {
  test('Group tables stands a row in pairs with a spacer between them, says what a field takes, and places by Enter', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await expect(layout.group).not.toBeChecked();
    await expect(layout.groupSize).toHaveCount(0);
    await layout.group.check();
    await expect(layout.groupSize).toHaveValue('2');
    await expect(layout.groupSpacer).toHaveValue('120');

    await layout.groupSize.fill('0');
    await expect(layout.groupSizeError).toHaveText('Type how many tables to a group, 1 to 50.');
    await expect(layout.groupSize).toHaveAttribute('aria-invalid', 'true');
    await expect(layout.groupSize).toHaveAttribute('aria-describedby', 'layout-group-size-error');
    await layout.groupSize.fill('2');
    await layout.groupSpacer.fill('wide');
    await expect(layout.groupSpacerError).toHaveText(
      "Type the spacer's width in centimetres, 0 to 1,000.",
    );
    await layout.drag([2000, 8000], [22_000, 8000]);
    await expect(layout.rowPoints).toHaveCount(2);
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.rowCount).toHaveCount(0);
    await layout.groupSpacer.fill('120');
    await expect(layout.groupSpacerError).toHaveCount(0);

    await expect(layout.rowTables).toHaveCount(8);
    await expect(layout.rowCount).toHaveText('8 tables');
    await layout.groupSpacer.blur();
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText('Added Gold row 1 to 8.');
    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(8);
    const gaps = floorBetween(tables);
    [0, 1200, 0, 1200, 0, 1200, 0].forEach((gap, i) => expect(gaps[i]).toBeCloseTo(gap, 0));
    for (const table of tables) expect(Math.abs(table.yMm - 8000)).toBeLessThan(2 * A_PIXEL_MM);
  });

  test('Group tables fills an area in pairs, each row from its own first pair, the same choice as the row', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [], [], 'fill');
    await layout.group.check();
    await layout.groupSpacer.fill('100');
    await layout.toolRow.click();
    await expect(layout.group).toBeChecked();
    await expect(layout.groupSpacer).toHaveValue('100');
    await layout.toolFill.click();

    await layout.drag([2000, 3000], [22_000, 6000]);
    await expect(layout.fillDialog).toBeVisible();
    await layout.fillFitChoice.check();
    await layout.saved(async () => {
      await layout.fillSubmit.click();
      await expect(layout.fillDialog).toBeHidden();
    });
    const tables = await stored(request, seeded.marketId);
    const rows = rowsOf(tables);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Math.abs(row[0].xMm - SIX_FOOT.widthMm / 2 - 2000)).toBeLessThan(2 * A_PIXEL_MM);
      const gaps = floorBetween(row);
      gaps.forEach((gap, i) => expect(gap).toBeCloseTo(i % 2 === 0 ? 0 : 1000, 0));
      expect(row.length).toBe(8);
    }
  });

  test("a point-to-point row's line holds to 15° steps, any angle with Shift, and Enter places the points' row, never the ghosts past it", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    const first: [number, number] = [3000, 12_000];
    const off: [number, number] = [11_000, 13_600];
    const offAngle = (Math.atan2(1600, 8000) * 180) / Math.PI;

    await layout.clickAt(first);
    await layout.hoverAt(off);
    await expect(layout.rowTables).toHaveCount(0);
    await expect(layout.rowGhosts.first()).toBeVisible();
    await expect(layout.rowCount).toHaveText(/^0 tables \(\d+ with a point here\)$/);
    await page.keyboard.press('Enter');
    await expect(layout.rowPoints).toHaveCount(1);
    await expect(layout.tables).toHaveCount(0);
    let [from, to] = [(await lineThrough(layout))[0], (await lineThrough(layout)).at(-1)!];
    expect(Math.abs(from.xMm - first[0])).toBeLessThan(2 * A_PIXEL_MM);
    expect(angleOf(from, to)).toBeCloseTo(15, 3);

    await page.keyboard.down('Shift');
    await expect
      .poll(async () => angleOf(from, (await lineThrough(layout)).at(-1)!))
      .toBeCloseTo(offAngle, 0);
    await page.keyboard.up('Shift');
    await expect
      .poll(async () => angleOf(from, (await lineThrough(layout)).at(-1)!))
      .toBeCloseTo(15, 3);

    await layout.clickAt(off);
    await expect(layout.rowPoints).toHaveCount(2);
    await layout.hoverAt([20_000, 15_000]);
    const [laid, withAPoint] = (await layout.rowCount.textContent())!.match(/\d+/g)!.map(Number);
    expect(withAPoint).toBeGreaterThan(laid);
    await expect(layout.rowTables).toHaveCount(laid);
    const ghosts = await layout.rowGhosts.count();
    expect(ghosts).toBeGreaterThanOrEqual(withAPoint - laid);
    expect(ghosts).toBeLessThanOrEqual(withAPoint);

    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.announcement).toHaveText(`Added Gold row 1 to ${laid}.`);
    const tables = await stored(request, seeded.marketId);
    expect(tables).toHaveLength(laid);
    for (const table of tables) expect(table.rotation).toBeCloseTo(15, 3);
    [from, to] = [
      { xMm: first[0], yMm: first[1] },
      { xMm: tables.at(-1)!.xMm, yMm: tables.at(-1)!.yMm },
    ];
    expect(Math.hypot(to.xMm - from.xMm, to.yMm - from.yMm)).toBeLessThan(Math.hypot(8000, 1600));
  });

  test('with "Spread evenly to the ends", the ghosts past an open row are the row a point there lays, spread whole again, and the click lays them', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout } = await open(page, request);
    await layout.rowSpread.check();
    await layout.rowSpread.blur();
    await layout.clickAt([2000, 6000]);
    await layout.clickAt([12_000, 6000]);
    await expect(layout.rowTables).toHaveCount(5);
    await layout.hoverAt([17_000, 6000]);
    await expect(layout.rowCount).toHaveText('5 tables (8 with a point here)');
    const laid = await shownAt(layout.rowTables);
    const ghosts = await shownAt(layout.rowGhosts);

    await layout.clickAt([17_000, 6000]);
    await expect(layout.rowPoints).toHaveCount(3);
    await layout.hoverAt([17_000, 6000]);
    await expect(layout.rowCount).toHaveText('8 tables');
    const after = await shownAt(layout.rowTables);
    const near = (a: ShownPose, b: ShownPose) =>
      Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) < 1 && Math.abs(a.rotation - b.rotation) < 0.01;
    for (const table of after) {
      expect(
        ghosts.some((ghost) => near(ghost, table)) || laid.some((was) => near(was, table)),
      ).toBe(true);
    }
    for (const ghost of ghosts) expect(after.some((table) => near(table, ghost))).toBe(true);
    expect(ghosts.length + laid.filter((was) => after.some((t) => near(t, was))).length).toBe(8);
  });

  test('a right-click drops a row or an area in hand and keeps its tool, and with nothing in hand puts Select back on, with no browser menu', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request);
    await page.evaluate(() => {
      const w = window as unknown as { menusRefused: boolean[] };
      w.menusRefused = [];
      window.addEventListener('contextmenu', (event) =>
        w.menusRefused.push(event.defaultPrevented),
      );
    });
    const menusRefused = () =>
      page.evaluate(() => (window as unknown as { menusRefused: boolean[] }).menusRefused);

    await layout.clickAt([3000, 4000]);
    await layout.clickAt([11_000, 4000]);
    await expect(layout.rowTables.first()).toBeVisible();
    await layout.rightClickAt([15_000, 9000]);
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.toolRow).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.announcement).toHaveText('Row dropped. No table was added.');
    await layout.drag([3000, 8000], [15_000, 8000]);
    await expect(layout.rowPoints).toHaveCount(2);
    await layout.rightClickAt([15_000, 12_000]);
    await expect(layout.rowPreview).toHaveCount(0);
    await expect(layout.toolRow).toHaveAttribute('aria-pressed', 'true');
    await layout.rightClickAt([15_000, 12_000]);
    await expect(layout.toolSelect).toHaveAttribute('aria-pressed', 'true');

    await layout.toolFill.click();
    await layout.clickAt([3000, 14_000]);
    await layout.clickAt([9000, 14_000]);
    await expect(layout.fillPoints).toHaveCount(2);
    await layout.rightClickAt([15_000, 18_000]);
    await expect(layout.fillPreview).toHaveCount(0);
    await expect(layout.toolFill).toHaveAttribute('aria-pressed', 'true');
    await layout.rightClickAt([15_000, 18_000]);
    await expect(layout.toolSelect).toHaveAttribute('aria-pressed', 'true');

    await layout.toolRow.click();
    await expect(layout.toolCard).toContainText('Right-click the map or press Escape for Select.');
    expect(await menusRefused()).toEqual([true, true, true, true, true]);
    expect(await stored(request, seeded.marketId)).toHaveLength(0);
  });
});

test.describe('Types and zones shape a hall', () => {
  test('Layout settings reopened while a removal is out keeps the focus when the row goes', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await layout.openSettings();
    await layout.typesAdd.click();
    await layout.typeTheType('Square 4 ft', '122', '122');

    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/table-types$/, async (route) => {
      await released;
      await route.continue();
    });
    const sent = page.waitForRequest(/\/table-types$/);
    await layout.chooseForType('Standard 6 ft', 'Remove');
    await sent;
    await page.keyboard.press('Escape');
    await expect(layout.settings).toBeHidden();
    await layout.openSettings();
    await expect(layout.typeMenuButton('Standard 6 ft')).toBeFocused();

    release();
    await expect(layout.typeRows).toHaveCount(1);
    await expect(layout.typeMenuButton('Square 4 ft')).toBeFocused();
  });

  test('a type added is offered for new tables and the selection, sizes its tables, and is kept while 12 tables are of it; types saved in one market are used in another', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: seedRow('sec-gold', [3000, 4000], 12),
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await expect(layout.tables).toHaveCount(12);
    await layout.openSettings();
    await expect(layout.typeRow('Standard 6 ft')).toContainText('183 x 76 cm');
    await expect(layout.typeRow('Standard 6 ft')).toContainText('12 tables');

    await layout.typesAdd.click();
    await expect(layout.typeDialog).toHaveAccessibleName('Add a table type');
    await expect(layout.typeUnit).toHaveValue('cm');
    await layout.typeTheType('Square 4 ft', '122', '122');
    await expect(layout.typeRow('Square 4 ft')).toContainText('122 x 122 cm');
    await expect(layout.typeRow('Square 4 ft')).toContainText('0 tables');
    await expect(layout.typesSaid).toHaveText('Added Square 4 ft.');
    await layout.settingsClose.click();
    await expect(layout.settings).toBeHidden();

    await layout.toolAdd.click();
    await expect(layout.addType.locator('option', { hasText: 'Square 4 ft' })).toHaveCount(1);
    await layout.toolSelect.click();
    await layout.stage.click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Control+a');
    await expect(layout.selectionType.locator('option', { hasText: 'Square 4 ft' })).toHaveCount(1);
    await layout.saved(async () => {
      await layout.selectionType.selectOption({ label: 'Square 4 ft' });
    });
    await expect(layout.table('Gold row 1, Square 4 ft')).toBeVisible();
    expect(await layout.tableTop('Gold row 1, Square 4 ft').getAttribute('width')).toBe('1220');
    await layout.openSettings();
    await expect(layout.typeRow('Square 4 ft')).toContainText('12 tables');

    await layout.chooseForType('Square 4 ft', 'Edit');
    await expect(layout.typeWidth).toHaveValue('122');
    await layout.typeTheType('Square 4 ft', '150', '150');
    await expect(layout.typeRow('Square 4 ft')).toContainText('150 x 150 cm');
    await expect
      .poll(() => layout.tableTop('Gold row 1, Square 4 ft').getAttribute('width'))
      .toBe('1500');

    await layout.chooseForType('Square 4 ft', 'Remove');
    await expect(layout.typesSaid).toHaveText('12 tables are Square 4 ft. Change them first.');
    await expect(layout.typeRows).toHaveCount(2);
    await layout.chooseForType('Standard 6 ft', 'Remove');
    await expect(layout.typesSaid).toHaveText('Removed Standard 6 ft.');
    await expect(layout.typeRows).toHaveCount(1);
    await expect(layout.typesAdd).toBeFocused();
    expect((await storedPlan(request, seeded.marketId)).tableTypes.map((t) => t.name)).toEqual([
      'Square 4 ft',
    ]);

    const venue = `Riverside Hall ${Date.now()}`;
    await layout.typesSave.click();
    await expect(layout.saveTypesDialog).toHaveAccessibleName('Save these types');
    await layout.saveTypesName.fill(venue);
    await layout.saveTypesSubmit.click();
    await expect(layout.saveTypesDialog).toBeHidden();
    await expect(layout.typesSaid).toHaveText(`Saved these types as ${venue}.`);

    const other = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
    });
    await layout.goto(other.marketId, other.upper.id);
    await layout.openSettings();
    await expect(layout.typeRows).toHaveCount(1);
    await layout.typesUseSaved.click();
    await expect(layout.savedTypesDialog).toHaveAccessibleName('Use saved types');
    const choice = layout.savedTypesDialog.getByRole('radio', { name: new RegExp(`^${venue}`) });
    await choice.check();
    const written = page.waitForResponse(
      (response) =>
        response.url().includes('/table-types') && response.request().method() === 'PUT',
    );
    await layout.savedTypesSubmit.click();
    expect((await written).ok()).toBe(true);
    await expect(layout.savedTypesDialog).toBeHidden();
    await expect(layout.typesSaid).toHaveText(`Added 1 type from ${venue}.`);
    await expect(layout.typeRow('Square 4 ft')).toContainText('150 x 150 cm');
    expect((await storedPlan(request, other.marketId)).tableTypes.map((t) => t.name)).toEqual([
      'Standard 6 ft',
      'Square 4 ft',
    ]);
  });

  test('a no-table zone dragged, added by Enter and named "Stage" is drawn hatched with its name, stays after a reload, and a table dropped on it is pushed off it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: [{ section: 'sec-gold', at: [4000, 4000] }],
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await expect(layout.tables).toHaveCount(1);
    await expect(layout.zonesCard).toHaveCount(0);

    await layout.toolZone.click();
    await expect(layout.toolZone).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.noZones).toBeVisible();
    await layout.drag([10_000, 8000], [16_000, 12_000], {
      hold: async () => expect(layout.zoneBox).toBeVisible(),
    });
    await expect(layout.zoneDraft).toBeVisible();
    await expect(layout.zones).toHaveCount(0);
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.zoneDraft).toHaveCount(0);
    await expect(layout.zoneLabels.first()).toBeFocused();
    await expect(layout.announcement).toHaveText(/^Added a no-table zone 6\.\d m by 4\.\d m\./);
    await layout.saved(async () => {
      await page.keyboard.type('Stage');
      await page.keyboard.press('Enter');
    });
    const zone = layout.zone('No-table zone: Stage');
    await expect(zone).toBeVisible();
    await expect(zone.getByTestId('layout-map-zone-box')).toHaveAttribute('fill', /^url\(#/);
    await expect(zone.getByTestId('layout-map-zone-label')).toHaveText('Stage');

    await page.reload();
    await expect(layout.zone('No-table zone: Stage')).toBeVisible();
    await page.keyboard.press('z');
    await expect(layout.zoneLabels.first()).toHaveValue('Stage');
    let [stored] = (await storedPlan(request, seeded.marketId)).floorplans[0].zones;
    expect(stored.label).toBe('Stage');
    expect(Math.abs(stored.xMm - 10_000)).toBeLessThan(A_PIXEL_MM);
    expect(Math.abs(stored.widthMm - 6000)).toBeLessThan(2 * A_PIXEL_MM);

    await page.keyboard.press('v');
    await layout.saved(() => layout.drag([4000, 4000], [13_000, 9_000]));
    const [table] = await storedLayoutTables(request, BACKEND_URL, seeded.marketId);
    [stored] = (await storedPlan(request, seeded.marketId)).floorplans[0].zones;
    const corners = tableCorners(table, SIX_FOOT);
    const stage = { left: stored.xMm, top: stored.yMm };
    const overStage = corners.some(
      (corner) =>
        corner.xMm > stage.left + 0.1 &&
        corner.xMm < stage.left + stored.widthMm - 0.1 &&
        corner.yMm > stage.top + 0.1 &&
        corner.yMm < stage.top + stored.depthMm - 0.1,
    );
    expect(overStage).toBe(false);
    expect(Math.abs(table.yMm + 380 - stored.yMm)).toBeLessThan(1);
    expect(Math.abs(table.xMm - 13_000)).toBeLessThan(A_PIXEL_MM);

    await page.keyboard.press('z');
    await layout.saved(() =>
      layout.zonesCard.getByRole('button', { name: 'Remove Stage', exact: true }).click(),
    );
    await expect(layout.zones).toHaveCount(0);
    await expect(layout.announcement).toHaveText('Removed the no-table zone Stage');
  });

  test('a no-table zone is a draft first: drawn, moved, sized by a corner and an edge, turned by its knob, added by Enter, and found turned after a reload', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: [{ section: 'sec-gold', at: [3000, 3000] }],
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await expect(layout.tables).toHaveCount(1);
    let saves = 0;
    page.on('request', (sent) => {
      if (sent.url().includes('/floorplans/save-to-market')) saves += 1;
    });
    const near = (value: number, to: number, within = 2 * A_PIXEL_MM) =>
      expect(Math.abs(value - to)).toBeLessThan(within);

    await layout.toolZone.click();
    await expect(layout.noZones).toContainText('Drag a box on the map');
    await expect(layout.zonesHint).toHaveText(
      'A box drawn is a draft to move, size and turn. Enter adds it; Escape or a right-click ' +
        'drops it.',
    );
    await layout.drag([6000, 6000], [12_000, 10_000]);
    await expect(layout.zoneDraft).toBeVisible();
    await expect(layout.zoneDraft.getByTestId('layout-zone-corner')).toHaveCount(4);
    await expect(layout.zoneDraft.getByTestId('layout-zone-edge-handle')).toHaveCount(4);
    await expect(layout.zoneTurn).toBeVisible();
    await expect(layout.hint).toContainText('Enter adds it; Escape or a right-click drops it.');
    let draft = (await layout.zoneDraftNow())!;
    near(draft.widthMm, 6000);
    near(draft.depthMm, 4000);

    await layout.dragFrom(layout.zoneDraftBody, [13_000, 10_000]);
    draft = (await layout.zoneDraftNow())!;
    near(draft.cxMm, 13_000);
    near(draft.cyMm, 10_000);
    near(draft.widthMm, 6000);

    await layout.dragFrom(layout.zoneCorner('1,1'), [17_000, 13_000]);
    draft = (await layout.zoneDraftNow())!;
    near(draft.widthMm, 7000);
    near(draft.depthMm, 5000);
    near(draft.cxMm - draft.widthMm / 2, 10_000);
    near(draft.cyMm - draft.depthMm / 2, 8000);

    await layout.dragFrom(layout.zoneEdgeHandle('1,0'), [19_000, 10_500]);
    draft = (await layout.zoneDraftNow())!;
    near(draft.widthMm, 9000);
    near(draft.depthMm, 5000);
    near(draft.cxMm - draft.widthMm / 2, 10_000);

    const centre = { x: draft.cxMm, y: draft.cyMm };
    const toward = (degrees: number): [number, number] => {
      const turn = ((degrees - 90) * Math.PI) / 180;
      return [centre.x + 5000 * Math.cos(turn), centre.y + 5000 * Math.sin(turn)];
    };
    await layout.dragFrom(layout.zoneTurn, toward(32));
    draft = (await layout.zoneDraftNow())!;
    expect(draft.rotation).toBe(30);
    near(draft.cxMm, centre.x, 1);
    await layout.dragFrom(layout.zoneTurn, toward(37), true);
    expect((await layout.zoneDraftNow())!.rotation).toBeCloseTo(37, 0);
    await layout.dragFrom(layout.zoneTurn, toward(30));
    expect((await layout.zoneDraftNow())!.rotation).toBe(30);
    await expect(layout.zoneEdge('1,0')).toHaveCSS('cursor', 'nwse-resize');
    await expect(layout.zones).toHaveCount(0);
    expect(saves).toBe(0);

    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.zoneDraft).toHaveCount(0);
    await expect(layout.zones).toHaveCount(1);
    await expect(layout.announcement).toHaveText(
      /^Added a no-table zone 9\.\d m by 5\.\d m, turned 30°\. Name it in the panel\.$/,
    );
    await expect(layout.zoneLabels.first()).toBeFocused();
    await expect(layout.zones.first()).toHaveAttribute('transform', /^rotate\(30 /);

    await page.reload();
    await expect(layout.zones).toHaveCount(1);
    await expect(layout.zones.first()).toHaveAttribute('transform', /^rotate\(30 /);
    const [stored] = (await storedPlan(request, seeded.marketId)).floorplans[0].zones;
    expect(stored.rotation).toBe(30);
    near(stored.widthMm, 9000);
    near(stored.depthMm, 5000);

    await page.keyboard.press('z');
    await layout.drag([22_000, 15_000], [26_000, 18_000]);
    await expect(layout.zoneDraft).toBeVisible();
    await layout.rightClickAt([24_000, 16_500]);
    await expect(layout.zoneDraft).toHaveCount(0);
    await expect(layout.toolZone).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.zones).toHaveCount(1);
    await layout.rightClickAt([24_000, 16_500]);
    await expect(layout.toolSelect).toHaveAttribute('aria-pressed', 'true');
  });

  test('a turned zone draft carried off the floorplan is kept by Enter, with what to do, and added once moved back on', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await layout.toolZone.click();
    await layout.drag([6000, 6000], [10_000, 8000]);
    await expect(layout.zoneDraft).toBeVisible();
    let draft = (await layout.zoneDraftNow())!;
    const centre = { x: draft.cxMm, y: draft.cyMm };
    const turn = (-45 * Math.PI) / 180;
    await layout.dragFrom(layout.zoneTurn, [
      centre.x + 5000 * Math.cos(turn),
      centre.y + 5000 * Math.sin(turn),
    ]);
    expect((await layout.zoneDraftNow())!.rotation).toBe(45);

    await layout.dragFrom(layout.zoneDraftBody, [-3000, 7000]);
    draft = (await layout.zoneDraftNow())!;
    expect(draft.cxMm).toBeLessThan(-2200);
    await page.keyboard.press('Enter');
    await expect(layout.status).toHaveText(
      'Too little of the zone is on the floorplan. Move it further on, then press Enter to add it.',
    );
    await expect(layout.zoneDraft).toBeVisible();
    await expect(layout.zones).toHaveCount(0);
    expect((await layout.zoneDraftNow())!.rotation).toBe(45);

    await layout.dragFrom(layout.zoneDraftBody, [8000, 7000]);
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.zoneDraft).toHaveCount(0);
    await expect(layout.zones).toHaveCount(1);
    await expect(layout.zones.first()).toHaveAttribute('transform', /^rotate\(45 /);
    const [stored] = (await storedPlan(request, seeded.marketId)).floorplans[0].zones;
    expect(stored.rotation).toBe(45);
  });

  test('the Floorplan menu hides and shows the image; a replaced image keeps every table where it was in metres and its old file is deleted', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      metresAcross: 30,
      tables: seedRow('sec-gold', [3000, 4000], 4),
    });
    const layout = new LayoutPage(page);
    await layout.goto(seeded.marketId, seeded.upper.id);
    await expect(layout.mapImage).toBeVisible();
    await layout.openViewMenu();
    await layout.viewShowImage.click();
    await expect(layout.viewShowImage).toHaveAttribute('aria-checked', 'false');
    await expect(layout.mapImage).toHaveCount(0);
    await layout.viewShowImage.click();
    await expect(layout.mapImage).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(layout.viewMenu).toHaveCount(0);

    const before = (await storedPlan(request, seeded.marketId)).floorplans[0];
    await layout.openSettings();
    await layout.replaceImage.click();
    await expect(layout.settings).toBeHidden();
    await expect(layout.editor).toHaveCount(0);
    await layout.replaceCancel.click();
    await expect(layout.stage).toBeVisible();

    await layout.openSettings();
    await layout.replaceImage.click();
    const refusedUpload = page.waitForResponse((r) => r.url().includes('/floorplans/upload'));
    await layout.uploadFileInput.setInputFiles(LAYOUT_FLOORPLAN_PATH);
    const { gridfs_id: refusedImage } = (await (await refusedUpload).json()) as {
      gridfs_id: string;
    };
    await expect(layout.calibration).toBeVisible();
    await page.route('**/floorplans/save-to-market', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Every table must stand inside the floorplan.' }),
      }),
    );
    await layout.setScale.click();
    await expect(page.getByTestId('layout-replace-error')).toHaveText(
      'Every table must stand inside the floorplan.',
    );
    await expect(layout.calibration).toBeVisible();
    await page.unroute('**/floorplans/save-to-market');
    await layout.calibrationCancel.click();
    await expect(layout.stage).toBeVisible();
    await expect(layout.saveState).toHaveText('Saved');
    await expect(layout.mapImage).toHaveAttribute('href', /^blob:/);
    await expect
      .poll(async () => (await request.get(`${BACKEND_URL}/floorplans/${refusedImage}`)).status())
      .toBe(404);
    expect((await storedPlan(request, seeded.marketId)).floorplans[0].imageGridfsId).toBe(
      before.imageGridfsId,
    );

    await layout.openSettings();
    await layout.replaceImage.click();
    await layout.uploadFileInput.setInputFiles(LAYOUT_FLOORPLAN_PATH);
    await expect(layout.calibration).toBeVisible();
    await expect(layout.length).toHaveValue('30');
    await expect(layout.calibrationCancel).toHaveText('Keep the current image');
    await layout.saved(() => layout.setScale.click());
    await expect(layout.stage).toBeVisible();
    await expect(layout.scale).toHaveText('30.0 m across');

    const after = (await storedPlan(request, seeded.marketId)).floorplans[0];
    expect(after.imageGridfsId).not.toBe(before.imageGridfsId);
    expect(after.tables.map(({ id, xMm, yMm }) => [id, xMm, yMm])).toEqual(
      before.tables.map(({ id, xMm, yMm }) => [id, xMm, yMm]),
    );
    const old = await request.get(`${BACKEND_URL}/floorplans/${before.imageGridfsId}`);
    expect(old.status()).toBe(404);
    const current = await request.get(`${BACKEND_URL}/floorplans/${after.imageGridfsId}`);
    expect(current.ok()).toBe(true);
  });
});
