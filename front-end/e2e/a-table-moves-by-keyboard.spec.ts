import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import { seedLayout, storedLayoutTables, type SeedTable, type SeededLayout } from './helpers/seeds';

const GOLD_1 = 'Gold row 1, Standard 6 ft';
const GOLD_2 = 'Gold row 2, Standard 6 ft';
const GOLD_3 = 'Gold row 3, Standard 6 ft';
const SILVER_1 = 'Silver aisle 1, Standard 6 ft';
const LOOSE = 'Table in no section, Standard 6 ft';

const HALL: SeedTable[] = [
  { section: 'sec-gold', at: [5000, 5000] },
  { section: 'sec-gold', at: [9000, 5000] },
  { section: 'sec-gold', at: [13_000, 5000] },
  { section: 'sec-silver', at: [9000, 8000] },
  { section: null, at: [20_000, 15_000] },
];

async function stored(request: APIRequestContext, marketId: string) {
  const tables = await storedLayoutTables(request, BACKEND_URL, marketId);
  return tables.map((table) => ({
    code: `${table.sectionId ?? 'none'} ${table.number ?? '-'}`,
    at: [table.xMm, table.yMm, table.rotation],
  }));
}

async function open(
  page: Page,
  request: APIRequestContext,
  tables: SeedTable[],
): Promise<{ layout: LayoutPage; seeded: SeededLayout }> {
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables,
  });
  const layout = new LayoutPage(page);
  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.stage).toBeVisible();
  await expect(layout.tables).toHaveCount(tables.length);
  return { layout, seeded };
}

async function inView(layout: LayoutPage, name: string): Promise<boolean> {
  const stage = (await layout.stage.boundingBox())!;
  const top = (await layout.tableTop(name).boundingBox())!;
  return (
    top.x >= stage.x &&
    top.y >= stage.y &&
    top.x + top.width <= stage.x + stage.width &&
    top.y + top.height <= stage.y + stage.height
  );
}

test.describe('A table moves by keyboard', () => {
  test('one Tab from the toolbar lands on the map, the arrow keys move between its tables, and the last one that way keeps the focus', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout } = await open(page, request, HALL);

    await layout.backToSetup.focus();
    await page.keyboard.press('Tab');
    await expect(layout.toolSelect).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(layout.toolAdd).toBeFocused();
    await page.keyboard.press('End');
    await expect(layout.shortcutsToggle).toBeFocused();
    await page.keyboard.press('Home');
    await expect(layout.toolSelect).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(layout.table(GOLD_1)).toBeFocused();
    await expect(layout.tableFocusBorder(GOLD_1)).toBeVisible();
    await expect(layout.map).toHaveAccessibleName('Upper Hall layout, 5 tables');
    await expect(layout.map).toHaveAccessibleDescription(/Enter picks a table up/);
    await expect(layout.hint).toContainText('The arrow keys move between tables.');

    await page.keyboard.press('ArrowRight');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(layout.table(SILVER_1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(layout.table(GOLD_1)).toBeFocused();

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(layout.table(GOLD_1)).toBeFocused();
    await expect(layout.announcement).toHaveText('');

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Tab');
    await expect(layout.viewMenuButton).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(layout.table(GOLD_1)).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(layout.viewMenuButton).toBeFocused();
    for (const next of [layout.zoomOut, layout.zoomIn, layout.fit]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(layout.sectionColour('Gold row')).toBeFocused();
    for (let back = 0; back < 5; back += 1) await page.keyboard.press('Shift+Tab');
    await expect(layout.table(GOLD_1)).toBeFocused();

    await page.reload();
    await expect(layout.tables).toHaveCount(HALL.length);
    await layout.selectNoSection.press('Enter');
    await expect(layout.selectionTitle).toHaveText('Table in no section');
    await layout.tabToTheMap();
    await expect(layout.table(LOOSE)).toBeFocused();
  });

  test('Enter picks a table up, the arrow keys move it 10 cm and 1 m with Shift, R turns it, and Enter drops it as one change', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);

    await layout.tabToTheMap();
    await expect(layout.table(GOLD_1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText(
      'Gold row 1 picked up: the arrow keys move it, R turns it, Enter drops it, Escape puts it back',
    );
    await expect(layout.table(GOLD_1)).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.table(GOLD_1)).toHaveAttribute('data-carried', '');
    await expect(layout.table(GOLD_1).getByTestId('layout-table-shadow')).toBeVisible();
    await expect(layout.hint).toHaveText(
      'Picked up: the arrow keys move it 10 cm, or 1 m with Shift. ' +
        'R turns it, Enter drops it and Escape puts it back.',
    );

    await page.keyboard.press('ArrowRight');
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 5.1 m, 5.0 m');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 5.1 m, 6.0 m');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 5.1 m, 5.8 m');
    await page.keyboard.press('r');
    await expect(layout.announcement).toHaveText('Gold row 1 turned to 90°');
    await page.keyboard.press('Shift+R');
    await expect(layout.announcement).toHaveText('Gold row 1 turned to 105°');
    await expect(layout.table(GOLD_1)).toBeFocused();
    await expect(layout.undo).toBeDisabled();
    await expect(layout.selectionPosition).toHaveText('5.1 m, 5.8 m');

    await layout.saved(async () => {
      await page.keyboard.press('Enter');
      await expect(layout.announcement).toHaveText('Gold row 1 dropped at 5.1 m, 5.8 m');
    });
    await expect(layout.table(GOLD_1)).not.toHaveAttribute('data-carried');
    await expect(layout.table(GOLD_1)).toBeFocused();
    expect((await stored(request, seeded.marketId))[0]).toEqual({
      code: 'sec-gold 1',
      at: [5100, 5800, 105],
    });

    await layout.saved(async () => {
      await page.keyboard.press('Control+z');
      await expect(layout.announcement).toHaveText('Undid the last change');
    });
    await expect(layout.undo).toBeDisabled();
    expect((await stored(request, seeded.marketId))[0].at).toEqual([5000, 5000, 0]);
  });

  test('R turns the selection only while the map has the keys, never from a control beside it', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);
    await layout.table(GOLD_1).click();
    await expect(layout.table(GOLD_1)).toHaveAttribute('aria-pressed', 'true');

    await layout.backToSetup.focus();
    await page.keyboard.press('r');
    await layout.table(GOLD_1).focus();
    await layout.saved(async () => {
      await page.keyboard.press('r');
      await expect(layout.announcement).toHaveText('Gold row 1 turned to 90°');
    });

    expect((await stored(request, seeded.marketId))[0].at).toEqual([5000, 5000, 90]);
  });

  test('Escape puts a picked-up table back where it was, a wall stops it, and nothing of it is saved', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [
      { section: 'sec-gold', at: [100, 5000] },
      { section: 'sec-gold', at: [9000, 5000] },
    ]);
    let saves = 0;
    page.on('request', (sent) => {
      if (sent.url().includes('/floorplans/save-to-market')) saves += 1;
    });

    await layout.tabToTheMap();
    await page.keyboard.press('Space');
    await expect(layout.announcement).toContainText('Gold row 1 picked up');
    await page.keyboard.press('ArrowLeft');
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 0.0 m, 5.0 m');
    await page.keyboard.press('ArrowLeft');
    await expect(layout.announcement).toHaveText('At the edge of the floorplan');
    await page.keyboard.press('ArrowLeft');
    await expect(layout.announcement).toHaveText('At the edge of the floorplan');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('r');
    await expect(layout.table(GOLD_1)).toHaveAttribute('transform', 'translate(0 6000) rotate(90)');

    await page.keyboard.press('Escape');
    await expect(layout.announcement).toHaveText('Gold row 1 put back at 0.1 m, 5.0 m');
    await expect(layout.table(GOLD_1)).toHaveAttribute(
      'transform',
      'translate(100 5000) rotate(0)',
    );
    await expect(layout.table(GOLD_1)).not.toHaveAttribute('data-carried');
    await expect(layout.table(GOLD_1)).toBeFocused();
    await expect(layout.table(GOLD_1)).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.undo).toBeDisabled();

    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText('Gold row 1 dropped at 0.1 m, 5.0 m');
    await expect(layout.undo).toBeDisabled();

    await page.keyboard.press('Alt+ArrowRight');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await layout.saved(async () => {
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    });
    expect(saves).toBe(1);
    expect(await stored(request, seeded.marketId)).toEqual([
      { code: 'sec-gold 1', at: [100, 5000, 0] },
      { code: 'sec-gold 2', at: [9000, 5100, 0] },
    ]);
  });

  test('Shift+Enter gathers a selection, which is picked up, moved and turned together, and dropped when the focus leaves the map', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);

    await layout.tabToTheMap();
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(layout.selectionTitle).toHaveText('2 tables selected');
    await page.keyboard.press('Shift+Enter');
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await page.keyboard.press('Shift+Enter');
    await expect(layout.selectionTitle).toHaveText('2 tables selected');

    await page.keyboard.press('Enter');
    await expect(layout.announcement).toHaveText(
      '2 tables picked up: the arrow keys move them, R turns them, Enter drops them, Escape puts them back',
    );
    await expect(layout.map.locator('[data-carried]')).toHaveCount(2);
    await page.keyboard.press('Shift+ArrowDown');
    await expect(layout.announcement).toHaveText('2 tables moved, Gold row 2 to 9.0 m, 6.0 m');
    await page.keyboard.press('r');
    await expect(layout.announcement).toHaveText('2 tables turned by 90°');

    await layout.saved(async () => {
      await page.keyboard.press('Tab');
      await expect(layout.announcement).toHaveText('2 tables dropped, Gold row 2 at 7.0 m, 8.0 m');
    });
    await expect(layout.map.locator('[data-carried]')).toHaveCount(0);
    expect((await stored(request, seeded.marketId)).slice(0, 3)).toEqual([
      { code: 'sec-gold 1', at: [7000, 4000, 90] },
      { code: 'sec-gold 2', at: [7000, 8000, 90] },
      { code: 'sec-gold 3', at: [13_000, 5000, 0] },
    ]);
    await layout.saved(() => layout.undo.click());
    expect((await stored(request, seeded.marketId)).slice(0, 2)).toEqual([
      { code: 'sec-gold 1', at: [5000, 5000, 0] },
      { code: 'sec-gold 2', at: [9000, 5000, 0] },
    ]);
  });

  test('with tables selected the arrow keys move them 10 cm, or 1 m with Shift, a key held one change said once, stopping at the edge', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, [
      { section: 'sec-gold', at: [5000, 5000] },
      { section: 'sec-gold', at: [29_700, 5000] },
    ]);
    await layout.clickAt([5000, 5000]);
    await expect(layout.table(GOLD_1)).toBeFocused();
    await layout.saved(() => page.keyboard.press('ArrowRight'));
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 5.1 m, 5.0 m');
    await layout.saved(() => page.keyboard.press('Shift+ArrowDown'));
    await expect(layout.announcement).toHaveText('Gold row 1 moved to 5.1 m, 6.0 m');
    expect((await stored(request, seeded.marketId))[0].at).toEqual([5100, 6000, 0]);
    await expect(layout.map.locator('[data-carried]')).toHaveCount(0);

    let saves = 0;
    page.on('request', (sent) => {
      if (sent.url().includes('/floorplans/save-to-market')) saves += 1;
    });
    await layout.saved(async () => {
      await page.keyboard.down('ArrowLeft');
      await page.keyboard.down('ArrowLeft');
      await page.keyboard.down('ArrowLeft');
      await expect(layout.table(GOLD_1)).toHaveAttribute('transform', /translate\(4800 6000\)/);
      await page.keyboard.up('ArrowLeft');
      await expect(layout.announcement).toHaveText('Gold row 1 moved to 4.8 m, 6.0 m');
    });
    expect(saves).toBe(1);
    await layout.saved(() => page.keyboard.press('Control+z'));
    expect((await stored(request, seeded.marketId))[0].at).toEqual([5100, 6000, 0]);

    await page.keyboard.press('Alt+ArrowRight');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await layout.clickAt([29_700, 5000]);
    await layout.saved(async () => {
      for (let press = 0; press < 6; press += 1) await page.keyboard.down('ArrowRight');
      await page.keyboard.up('ArrowRight');
    });
    expect((await stored(request, seeded.marketId))[1].at).toEqual([30_000, 5000, 0]);
    await page.keyboard.press('ArrowRight');
    await expect(layout.announcement).toHaveText('At the edge of the floorplan');
    await layout.saved(() => page.keyboard.press('ArrowLeft'));
    expect((await stored(request, seeded.marketId))[1].at).toEqual([29_900, 5000, 0]);
  });

  test('"Select them" gives the map the focus, so the arrow keys move the tables in no section at once', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);
    await layout.selectNoSection.click();
    await expect(layout.selectionTitle).toHaveText('Table in no section');
    await expect(layout.table(LOOSE)).toBeFocused();
    await layout.saved(() => page.keyboard.press('ArrowUp'));
    expect((await stored(request, seeded.marketId))[4]).toEqual({
      code: 'none -',
      at: [20_000, 14_900, 0],
    });
  });

  test('Space picks up with the pointer left over the map, and Enter under a pointer press picks nothing up', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);

    const floor = await layout.onScreen([20_000, 5000]);
    await page.mouse.move(floor.x, floor.y);
    await layout.tabToTheMap();
    await page.keyboard.press('Space');
    await expect(layout.announcement).toContainText('Gold row 1 picked up');
    await page.keyboard.press('Escape');

    await layout.saved(() =>
      layout.drag([9000, 5000], [9000, 12_000], {
        hold: async () => {
          await page.keyboard.press('Enter');
          await expect(layout.map.locator('[data-carried]')).toHaveCount(0);
        },
      }),
    );
    const moved = (await stored(request, seeded.marketId))[1];
    expect(moved.code).toBe('sec-gold 2');
    expect(moved.at[0]).toBeCloseTo(9000, -2);
    expect(moved.at[1]).toBeCloseTo(12_000, -2);
    await expect(layout.announcement).toContainText('Gold row 2 moved to');
  });

  test('Delete removes, Ctrl+D duplicates, Ctrl+A selects every table and Escape none, each said, and the focus is never lost', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);

    await layout.tabToTheMap();
    await page.keyboard.press('ArrowRight');
    await expect(layout.table(GOLD_2)).toBeFocused();
    await layout.saved(async () => {
      await page.keyboard.press('Delete');
      await expect(layout.announcement).toHaveText('Removed Gold row 2');
    });
    await expect(layout.tables).toHaveCount(4);
    await expect(layout.table(SILVER_1)).toBeFocused();

    await layout.saved(async () => {
      await page.keyboard.press('Control+d');
      await expect(layout.announcement).toHaveText('Added Silver aisle 2');
    });
    await expect(layout.table('Silver aisle 2, Standard 6 ft')).toBeFocused();
    await expect(layout.selectionTitle).toHaveText('Silver aisle 2');

    await layout.saved(async () => {
      await page.keyboard.press('Backspace');
      await expect(layout.announcement).toHaveText('Removed Silver aisle 2');
    });
    await expect(layout.table(SILVER_1)).toBeFocused();

    await page.keyboard.press('Control+a');
    await expect(layout.announcement).toHaveText('4 tables selected');
    await expect(layout.selectionTitle).toHaveText('4 tables selected');
    await page.keyboard.press('Escape');
    await expect(layout.announcement).toHaveText('Nothing selected');
    await expect(layout.selectionTitle).toHaveText('Selection');

    await page.keyboard.press('Control+a');
    await layout.saved(async () => {
      await page.keyboard.press('Delete');
      await expect(layout.announcement).toHaveText('Removed 4 tables');
    });
    await expect(layout.tables).toHaveCount(0);
    await expect(layout.map).toBeFocused();
    expect(await stored(request, seeded.marketId)).toEqual([]);

    await layout.saved(async () => {
      await page.keyboard.press('Control+z');
      await expect(layout.announcement).toHaveText('Undid the last change');
    });
    await expect(layout.tables).toHaveCount(4);
    await layout.saved(async () => {
      await page.keyboard.press('Control+Shift+z');
      await expect(layout.announcement).toHaveText('Redid the change');
    });
    await expect(layout.tables).toHaveCount(0);
    await layout.saved(() => page.keyboard.press('Control+z'));
    await layout.saved(async () => {
      await page.keyboard.press('Control+y');
      await expect(layout.announcement).toHaveText('Redid the change');
    });
    await expect(layout.tables).toHaveCount(0);
  });

  test('no shortcut fires while a field of the page has the focus', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, HALL);
    const before = await stored(request, seeded.marketId);
    let saves = 0;
    page.on('request', (sent) => {
      if (sent.url().includes('/floorplans/save-to-market')) saves += 1;
    });

    await layout.tabToTheMap();
    await page.keyboard.press('Shift+Enter');
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await layout.selectionSection.focus();
    const zoom = await layout.zoom.textContent();
    for (const key of ['Delete', 'Backspace', 'Control+d', 'Control+a', 'r', 'Shift+R', '0']) {
      await page.keyboard.press(key);
    }
    for (const key of ['+', '-', 'Control+z', 'Control+y']) await page.keyboard.press(key);
    await expect(layout.selectionSection).toBeFocused();
    await expect(layout.tables).toHaveCount(HALL.length);
    await expect(layout.selectionTitle).toHaveText('Gold row 1');
    await expect(layout.table(GOLD_1)).toHaveAttribute(
      'transform',
      'translate(5000 5000) rotate(0)',
    );
    await expect(layout.zoom).toHaveText(zoom!);
    await expect(layout.announcement).toHaveText('');

    await layout.selectionTurn.focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+d');
    await expect(layout.tables).toHaveCount(HALL.length);

    await layout.tabToTheMap();
    await layout.saved(async () => {
      await page.keyboard.press('Delete');
      await expect(layout.announcement).toHaveText('Removed Gold row 1');
    });
    expect(saves).toBe(1);
    expect(await stored(request, seeded.marketId)).toHaveLength(before.length - 1);
  });

  test('+ and - zoom, 0 fits, and the view follows the table the keys are on', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout } = await open(page, request, HALL);
    const fitted = await layout.zoom.textContent();

    await layout.tabToTheMap();
    await expect(layout.table(GOLD_1)).toBeFocused();
    for (
      let press = 0;
      press < 7 && (await layout.zoom.textContent()) !== 'Zoom 300%';
      press += 1
    ) {
      await page.keyboard.press('+');
    }
    await expect(layout.zoom).toHaveText('Zoom 300%');
    expect(await inView(layout, GOLD_1)).toBe(true);
    expect(await inView(layout, LOOSE)).toBe(false);
    await page.keyboard.press('-');
    await expect(layout.zoom).toHaveText('Zoom 200%');

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(layout.table(GOLD_3)).toBeFocused();
    await expect.poll(() => inView(layout, GOLD_3)).toBe(true);
    await page.keyboard.press('ArrowDown');
    await expect(layout.table(LOOSE)).toBeFocused();
    await expect.poll(() => inView(layout, LOOSE)).toBe(true);

    await page.keyboard.press('Enter');
    for (let press = 0; press < 8; press += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect(layout.announcement).toHaveText('Table in no section moved to 28.0 m, 15.0 m');
    await expect.poll(() => inView(layout, LOOSE)).toBe(true);
    await page.keyboard.press('Escape');

    await page.keyboard.press('0');
    await expect(layout.zoom).toHaveText(fitted!);
  });

  test('with Add table on, Enter places a table at the middle of the view, the next beside it, on a map with no table', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout, seeded } = await open(page, request, []);

    await layout.toolSelect.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(layout.toolAdd).toHaveAttribute('aria-pressed', 'true');
    await layout.tabToTheMap();
    await expect(layout.map).toBeFocused();
    await expect(layout.hint).toHaveText(
      'Enter places a table at the middle of the view. The arrow keys move between tables.',
    );

    await layout.saved(async () => {
      await page.keyboard.press('Enter');
      await expect(layout.announcement).toHaveText('Added Gold row 1');
      await expect(layout.table(GOLD_1)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(layout.announcement).toHaveText('Added Gold row 2');
      await expect(layout.table(GOLD_2)).toBeFocused();
    });
    expect(await stored(request, seeded.marketId)).toEqual([
      { code: 'sec-gold 1', at: [15_000, 11_250, 0] },
      { code: 'sec-gold 2', at: [15_000, 12_310, 0] },
    ]);
  });

  test('the keyboard button and ? show the keys, the tools first, as the person left them', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { layout } = await open(page, request, HALL);

    await expect(layout.shortcuts).toHaveCount(0);
    await expect(layout.shortcutsToggle).toHaveAccessibleName('Keyboard shortcuts');
    await expect(layout.shortcutsToggle).toHaveAttribute('aria-pressed', 'false');
    await layout.toolZone.focus();
    await page.keyboard.press('ArrowRight');
    await expect(layout.shortcutsToggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(layout.shortcuts).toBeVisible();
    await expect(layout.shortcutsToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(layout.keyboard.locator('h3').first()).toHaveText('Tools');
    for (const line of [
      'Select',
      'Add table',
      'Row of tables',
      'Fill an area',
      'No-table zone',
      'Back to Select, with nothing being drawn',
      'Show or hide these shortcuts',
      'Move to the nearest table that way',
      'Pick up the table, or the selection it is in',
      'Select the table, or take it out',
      'Move them 10 cm, or 1 m with Shift',
      'Turn them 90°, or 15° with Shift',
      'Drop them',
      'Put them back',
      'Remove it',
      'Duplicate it',
      'Select every table',
      'Select nothing',
      'With Add table on, place a table at the middle of the view',
      'Undo',
      'Redo',
      'Zoom in and out',
      'Fit the floorplan',
    ]) {
      await expect(layout.keyboard.getByText(line, { exact: true })).toBeVisible();
    }

    await layout.table(GOLD_1).focus();
    await page.keyboard.press('?');
    await expect(layout.shortcuts).toHaveCount(0);
    await page.keyboard.press('?');
    await expect(layout.shortcuts).toBeVisible();
    await page.reload();
    await expect(layout.tables).toHaveCount(HALL.length);
    await expect(layout.shortcuts).toBeVisible();
    await layout.shortcutsClose.click();
    await expect(layout.shortcuts).toHaveCount(0);
    await expect(layout.shortcutsToggle).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(layout.tables).toHaveCount(HALL.length);
    await expect(layout.shortcuts).toHaveCount(0);
  });
});
