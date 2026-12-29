import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { eachWindow, expectLaidOut, openEntry } from './helpers/componentLibrary';
import { inTheWindow } from './helpers/phoneWindow';
import { settle } from './helpers/settle';

const ANSWERS = 228;
const MOST_CHOSEN = 'Stickers';
const SECOND_CHOSEN = 'Art prints';
const QUESTION = 'What kinds of work will you sell?';
const DATES = ['2024-04-22', '2024-04-23', '2024-04-24', '2024-04-25'];

const foldOf = (page: Page, testid: string) => page.getByTestId(`${testid}-fold`);
const sectionId = (date: string, wing: string) => `library-l7-${date}-${wing}`;
const seats = (page: Page, testid: string) => page.getByTestId(`${testid}-row`);

async function expectInTheWindow(page: Page, thing: Locator, what: string) {
  await settle(page);
  const box = (await thing.boundingBox())!;
  const { height } = page.viewportSize()!;
  expect(box.y, `${what}: its top is in the window`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what}: its bottom is in the window`).toBeLessThanOrEqual(height);
  const onTop = await thing.evaluate((element) => {
    const { x, y, width, height: tall } = element.getBoundingClientRect();
    const top = document.elementFromPoint(x + width / 2, y + tall / 2);
    return Boolean(top && (element === top || element.contains(top)));
  });
  expect(onTop, `${what}: nothing covers it`).toBe(true);
}

eachWindow('the folds entry', (size) => {
  const { press } = inTheWindow(size);

  test.beforeEach(async ({ page }) => {
    await openEntry(page, 'folds');
  });

  test('names what it serves, draws L11 beside today, and ends with the choices left', async ({
    page,
    expectAccessible,
  }) => {
    await expect(page.getByTestId('library-serves')).toContainText('L7, L11');

    await expect(page.getByTestId('library-l11-today')).toHaveCount(ANSWERS);
    await expect(page.getByTestId('library-l11')).toHaveCount(10);

    const choices = page.getByTestId('choices-for-you');
    await expect(choices).toContainText('Bars before the fold');
    await expect(choices).toContainText('Unfolding the bars in place, or in a dialog');
    await expect(choices).toContainText('Rows before a group folds');
    await expect(choices).toContainText('Unfolding a section in place');
    await expect(
      choices.getByText('Bars before the fold:'),
      'a choice leads with its name',
    ).toHaveCSS('font-weight', '600');

    await expectLaidOut(page, size, 'the folds entry');
    await expectAccessible('the folds entry');
  });

  test("today's bars scroll in a box a key can reach, so the page goes on", async ({ page }) => {
    const box = page.getByTestId('library-l11-today-box');
    const { scrollHeight, clientHeight } = await box.evaluate((element) => ({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }));
    expect(scrollHeight).toBeGreaterThan(clientHeight);
    await expect(page.getByTestId('library-l11-today-box-shade-bottom')).toBeVisible();

    await box.focus();
    await expect(box, 'its halo is inside, since the box would clip one outside').toHaveCSS(
      'box-shadow',
      /inset/,
    );
    await page.keyboard.press('End');
    await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByTestId('library-l11-today-box-shade-bottom')).toHaveCount(0);
    await expect(page.getByTestId('library-l11-today-box-shade-top')).toBeVisible();
  });

  test('the bars unfold in place, by count, and fold again', async ({ page, expectAccessible }) => {
    const rows = page.getByTestId('library-l11');
    const fold = foldOf(page, 'library-l11');
    await expect(rows.first()).toContainText(MOST_CHOSEN);
    await expect(rows.nth(1)).toContainText(SECOND_CHOSEN);
    await expect(fold).toHaveText(`${ANSWERS - 10} more answers to ${QUESTION}`);

    await press(fold);
    await expect(rows).toHaveCount(ANSWERS);
    await expect(fold).toHaveText(`Show fewer answers to ${QUESTION}`);
    await expect(rows.first()).toContainText(MOST_CHOSEN);
    const focusIsOnItsItem = await rows
      .nth(10)
      .evaluate((row) => row.parentElement === document.activeElement);
    expect(focusIsOnItsItem, 'the first new row has the focus').toBe(true);
    await expectLaidOut(page, size, 'the bars unfolded');
    await expectAccessible('the bars unfolded');

    await fold.scrollIntoViewIfNeeded();
    await press(fold);
    await expect(rows).toHaveCount(10);
    await expect(fold).toHaveText(`${ANSWERS - 10} more answers to ${QUESTION}`);
    await expect(fold).toBeFocused();
    await expectInTheWindow(page, fold, 'the button, folded again');
  });

  test('rows that lead somewhere fold as well, and the first new one still leads there', async ({
    page,
  }) => {
    const rows = page.getByTestId('library-bars-links');
    await expect(rows).toHaveCount(2);
    await press(foldOf(page, 'library-bars-links'));
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(2)).toHaveAttribute('href', /\/dev\/components\/folds\?answer=/);

    const panel = page.getByRole('region', { name: 'Rows that lead somewhere, folded past 2' });
    await expect(panel.getByTestId('read-out')).toHaveText('Led to: nothing');
    await press(rows.first());
    await expect(panel.getByTestId('read-out')).toHaveText(`Led to: ${MOST_CHOSEN}`);
    await expect(rows, 'the press leaves the fold as it was').toHaveCount(4);
  });

  test("a seat row is the result's, and a press reads out under it, in view", async ({ page }) => {
    const row = seats(page, sectionId(DATES[3]!, 'south')).nth(19);
    await expect(row).toContainText('South Wing 20');
    await expect(row.getByTestId('tables-table-choice')).toHaveText('Full Table');
    await expect(row.getByTestId('tables-seat-occupied')).toHaveCount(1);
    await expect(row.getByTestId('read-out')).toHaveCount(0);

    await press(row.getByTestId('tables-seat-change'));
    await expect(row.getByTestId('read-out')).toContainText('Pressed: Change South Wing 20');
    await expectInTheWindow(page, row.getByTestId('read-out'), 'the read-out');
    await press(row.getByTestId('tables-seat-vendor'));
    await expect(row.getByTestId('read-out')).toContainText('Pressed: The drawer of');
  });

  test('a seat in the states panels reads out as well', async ({ page }) => {
    const row = seats(page, 'library-group-under').first();
    await press(row.getByTestId('tables-seat-vendor'));
    await expect(row.getByTestId('read-out')).toContainText('Pressed: The drawer of');
  });

  test('a heading longer than the line wraps inside its button', async ({ page }) => {
    const fold = foldOf(page, 'library-group-long');
    await expect(fold).toContainText('Show all 31 in');
    const lines = await fold.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect(lines, 'its words take more than one line').toBeGreaterThan(1);
    const { scrollWidth, clientWidth } = await fold.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(scrollWidth, 'nothing runs out of the button').toBeLessThanOrEqual(clientWidth);
  });
});
