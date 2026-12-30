import { test, expect } from './fixtures';
import { eachWindow, expectLaidOut, openEntry } from './helpers/componentLibrary';
import { inTheWindow } from './helpers/phoneWindow';
import { sweep } from './helpers/contrastSweep';

const SECTIONS = [
  'Buttons',
  'Signs',
  'Buttons that read as links',
  'Menu rows',
  'Tabs',
  'Fields',
  'Chips',
  'Add-row, drag handle and link',
  'Card grid',
  'Note and choice cards',
];

eachWindow('the primitives entry', (size) => {
  test('shows every primitive, labelled, and fits the window', async ({ page }) => {
    await openEntry(page, 'primitives');

    const entry = page.getByTestId('library-entry-primitives');
    for (const title of SECTIONS) {
      await expect(
        entry.getByRole('heading', { level: 2, name: title, exact: true }),
      ).toBeVisible();
    }
    for (const label of ['Primary', 'Secondary', 'Destructive', 'Compact', 'Select: disabled']) {
      await expect(entry.getByRole('region', { name: label, exact: true })).toBeVisible();
    }
    await expect(entry.getByTestId('primitives-chip')).toHaveCount(5);
    await expect(page.getByTestId('choices-for-you')).toBeVisible();

    const signs = entry.getByRole('region', { name: 'Signs', exact: true }).getByRole('button');
    expect(await signs.count(), 'the Signs section draws its signs').toBeGreaterThan(20);
    for (const sign of await signs.all()) await expect(sign).toHaveAccessibleName(/\w/);

    await expectLaidOut(page, size, 'the primitives entry');
  });

  test('its live controls act, and read out what they hold', async ({ page }) => {
    await openEntry(page, 'primitives');
    const press = inTheWindow(size).press;

    const toggles = page.getByRole('group', { name: 'Statuses' });
    await press(toggles.getByRole('button', { name: 'Approved' }));
    await expect(toggles.getByRole('button', { name: 'Approved' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const toggled = page.getByRole('region', { name: 'Toggle (aria-pressed)' });
    await expect(toggled.getByTestId('read-out')).toHaveText('Pressed: Open, Approved');

    const filled = page.getByRole('region', { name: 'Text: filled' });
    await filled.getByRole('textbox').fill('Example Prints');
    await expect(filled.getByTestId('read-out')).toHaveText('Typed: Example Prints');

    const section = page.getByRole('region', { name: 'Select: filled' });
    await section.getByRole('combobox').selectOption('South Wing');
    await expect(section.getByTestId('read-out')).toHaveText('Chosen: South Wing');
  });

  test('its signs, links, menu rows and tabs act, and read out what they did', async ({ page }) => {
    await openEntry(page, 'primitives');
    const press = inTheWindow(size).press;
    const readOutOf = (title: string) =>
      page.getByRole('region', { name: title, exact: true }).getByTestId('read-out').last();

    await press(page.getByRole('button', { name: 'Move down', exact: true }));
    await expect(readOutOf('Signs')).toHaveText('Last pressed: Move down');
    await press(page.getByRole('button', { name: 'Clear the search', exact: true }));
    await expect(readOutOf('Signs')).toHaveText('Last pressed: Clear the search');
    await press(page.getByRole('button', { name: 'Close the note', exact: true }));
    await expect(readOutOf('Signs')).toHaveText('Last pressed: Close the note');
    for (const name of ['Row menu', 'Site menu']) {
      const opener = page.getByRole('button', { name, exact: true });
      await expect(opener).toHaveAttribute('aria-expanded', 'true');
      await press(opener);
      await expect(opener).toHaveAttribute('aria-expanded', 'false');
      await expect(readOutOf('Signs')).toHaveText(`Last pressed: ${name}`);
    }

    const links = page.getByRole('region', { name: 'Buttons that read as links', exact: true });
    for (const name of ['Clear the filters', 'Show the history', 'see every vendor']) {
      await press(links.getByRole('button', { name, exact: true }));
      await expect(readOutOf('Buttons that read as links')).toHaveText(`Last pressed: ${name}`);
    }

    const menu = page.getByRole('menu', { name: 'A menu', exact: true });
    await press(menu.getByRole('menuitem', { name: 'Rename' }));
    await expect(readOutOf('Menu rows')).toHaveText('Last pressed: Rename');
    const disabled = menu.getByRole('menuitem', { name: 'Delete' });
    await expect(disabled).toBeDisabled();
    await disabled.click({ force: true });
    await expect(readOutOf('Menu rows')).toHaveText('Last pressed: Rename');

    const tabs = page.getByRole('tablist', { name: 'Vendor details', exact: true });
    await press(tabs.getByRole('tab', { name: 'History' }));
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText('History');
    await expect(readOutOf('Tabs')).toHaveText('Open: History');
  });
});

const LIVE = [
  { title: 'Buttons', atLeast: 9 },
  { title: 'Signs', atLeast: 6 },
  { title: 'Buttons that read as links', atLeast: 3 },
  { title: 'Menu rows', atLeast: 2 },
  { title: 'Tabs', atLeast: 3 },
];

for (const { title, atLeast } of LIVE) {
  test(`every live button of ${title} keeps AA when hovered and held down`, async ({ page }) => {
    await openEntry(page, 'primitives');
    const entry = page.getByTestId('library-entry-primitives');
    await expect(entry.getByRole('heading', { level: 2, name: title, exact: true })).toBeVisible();
    const buttons = entry
      .getByRole('region', { name: title, exact: true })
      .locator('button:not(:disabled, [aria-disabled="true"], [tabindex="-1"])');
    const count = await buttons.count();
    expect(count, `${title} draws its live buttons`).toBeGreaterThanOrEqual(atLeast);

    const settled = () =>
      page.evaluate(() => Promise.all(document.getAnimations().map((motion) => motion.finished)));
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const name =
        (await button.getAttribute('aria-label')) ?? (await button.textContent())?.trim();
      await button.hover();
      await settled();
      const hovered = await sweep(page);
      expect(hovered.checked, 'the sweep measured the page').toBeGreaterThan(0);
      expect(hovered.failures, `"${name}" hovered`).toEqual([]);

      await page.mouse.down();
      await settled();
      expect((await sweep(page)).failures, `"${name}" held down`).toEqual([]);
      await page.mouse.up();
    }
  });
}
