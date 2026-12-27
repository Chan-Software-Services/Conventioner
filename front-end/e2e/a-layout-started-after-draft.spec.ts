import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { LayoutPage } from './pages/LayoutPage';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { LAYOUT_FLOORPLAN_PATH, storedLayoutTables } from './helpers/seeds';

const PLAN = 6;
const named = (number: number) => `Hall A ${number}, Standard 6 ft`;

test.describe('A layout started after Draft', () => {
  test('follows the plan: a row placed up to the count, a number set, the counts read, the layout kept', async ({
    authenticatedPage: page,
    request,
  }) => {
    test.setTimeout(120_000);
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { tables: PLAN },
    );
    const layout = new LayoutPage(page);
    await layout.goto(marketId);

    await expect(layout.followsPlan).toBeVisible();
    await expect(layout.setupSettled).toHaveCount(0);
    await expect(layout.uploadDropzone).toBeVisible();
    await layout.uploadFileInput.setInputFiles(LAYOUT_FLOORPLAN_PATH);
    await expect(layout.calibrationMap).toBeVisible();
    await layout.calibrate([0, 300], [800, 300], '30');
    await expect(layout.scale).toHaveText('30.0 m across');

    await expect(layout.followsPlan).toHaveText(
      "This layout follows the plan: place each section's tables, up to its count. The seats " +
        'themselves are settled.',
    );
    await expect(layout.setupSettled).toHaveCount(0);
    await expect(layout.toolAdd).toBeEnabled();
    await expect(layout.toolRow).toBeEnabled();
    await expect(layout.toolFill).toBeEnabled();
    await layout.openSettings();
    await expect(layout.typesAdd).toBeDisabled();
    await layout.settingsClose.click();
    await expect(layout.settings).toBeHidden();
    await expect(layout.sectionCounts).toHaveText('0 of 6');

    await layout.toolRow.click();
    await expect(layout.addSection.locator('option:checked')).toHaveText('Hall A');
    await layout.drag([2000, 3000], [18_000, 3000], {
      hold: async () => {
        await expect(layout.rowCount).toHaveText('8 tables');
      },
    });
    await layout.saved(() => page.keyboard.press('Enter'));
    await expect(layout.status).toHaveText('Hall A has 6 tables in the plan; 6 were placed.');
    await expect(layout.tables).toHaveCount(PLAN);
    await expect(layout.sectionCounts).toHaveText('6 of 6');

    await layout.drag([2000, 9000], [8000, 9000]);
    await page.keyboard.press('Enter');
    await expect(layout.status).toHaveText("Hall A's 6 tables are all on the layout.");
    await expect(layout.tables).toHaveCount(PLAN);

    await layout.toolSelect.click();
    await layout.table(named(3)).click();
    await expect(layout.selectionTitle).toHaveText('Hall A 3');
    await expect(layout.selectionSection).toBeEnabled();
    await expect(layout.selectionType).toBeDisabled();
    await layout.saved(() => layout.selectionRemove.click());
    await expect(layout.sectionCounts).toHaveText('5 of 6');
    for (const number of [1, 2, 4, 5, 6]) await expect(layout.table(named(number))).toBeVisible();

    await layout.table(named(6)).click();
    await expect(layout.selectionNumber).toHaveValue('6');
    await layout.selectionNumber.fill('7');
    await layout.selectionNumber.press('Enter');
    await expect(layout.selectionNumberError).toHaveText('Type a number from 1 to 6.');
    await layout.saved(async () => {
      await layout.selectionNumber.fill('3');
      await layout.selectionNumber.press('Enter');
    });
    await expect(layout.selectionTitle).toHaveText('Hall A 3');
    await expect(layout.selectionNumberError).toHaveCount(0);

    const where = async () =>
      new Map(
        (await storedLayoutTables(request, BACKEND_URL, marketId)).map((table) => [
          table.number,
          table.xMm,
        ]),
      );
    const before = await where();
    await layout.table(named(1)).click();
    await layout.saved(async () => {
      await layout.selectionNumber.fill('2');
      await layout.selectionNumber.press('Enter');
    });
    await expect(layout.selectionTitle).toHaveText('Hall A 2');
    const after = await where();
    expect([after.get(1), after.get(2)]).toEqual([before.get(2), before.get(1)]);
    expect([...after.keys()].sort()).toEqual([1, 2, 3, 4, 5]);

    await page.reload();
    await expect(layout.tables).toHaveCount(5);
    await expect(layout.followsPlan).toBeVisible();
    await expect(layout.sectionCounts).toHaveText('5 of 6');
    for (const number of [1, 2, 3, 4, 5]) await expect(layout.table(named(number))).toBeVisible();
    const read = await request.get(`${BACKEND_URL}/markets/${marketId}`);
    const { market } = (await read.json()) as {
      market: { setupObject: { sections: { count: number }[]; floorplans: unknown[] } };
    };
    expect(market.setupObject.sections.map((section) => section.count)).toEqual([PLAN]);
  });
});
