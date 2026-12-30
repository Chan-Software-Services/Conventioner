import type { Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { test, expect } from './fixtures';
import { barWidth, withClassicBars } from './helpers/classicBars';
import { disabledWithoutLine } from './helpers/contrastSweep';
import { eachWindow, expectLaidOut, openEntry } from './helpers/componentLibrary';
import { inTheWindow, type PhoneOrDesk } from './helpers/phoneWindow';

const SECTIONS = [
  'Sizes',
  'The window scrolls, or only the body',
  'The body scrolls, with a tray',
  'The body scrolls, with nothing else to focus or no form',
  'The body scrolls, as tall as a short list on a phone',
  'Every behaviour kept',
];

const PX_PER_REM = 16;
const STEPS = { narrow: 26 * PX_PER_REM, wide: 38 * PX_PER_REM, broad: 60 * PX_PER_REM } as const;
const GUTTER = 16;
const LONG_DIALOG_GUTTER_PX = 24;
const ACTIONS_INSET_PX = 8;
const WINDOW_INSET_PX = 16;

const SHORT = 'A short dialog: the whole window scrolls';
const LONG = 'A long dialog: only the body';

const opener = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const dialogWindow = (page: Page, testid: string) => page.getByTestId(`library-${testid}-window`);
const readOut = (page: Page, panel: string) =>
  page.getByRole('region', { name: panel, exact: true }).getByTestId('read-out');

async function openDialog(page: Page, size: PhoneOrDesk, button: string | RegExp, testid: string) {
  await inTheWindow(size).press(opener(page, button));
  const window = dialogWindow(page, testid);
  await expect(window).toBeVisible();
  return window;
}

async function scrollBody(body: Locator, to: 'top' | 'bottom') {
  await body.evaluate((el, end) => {
    el.scrollTop = end === 'top' ? 0 : el.scrollHeight;
  }, to);
}

async function expectNothingClipped(body: Locator, what: string) {
  const overflow = await body.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const right = box.left + el.clientLeft + el.clientWidth;
    const past = [...el.querySelectorAll('*')]
      .map((child) => child.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.right > right + 0.5).length;
    return { sideways: el.scrollWidth - el.clientWidth, past };
  });
  expect(overflow, `${what}: nothing runs past the body's right edge`).toEqual({
    sideways: 0,
    past: 0,
  });
}

eachWindow('the dialog entry', (size) => {
  test('shows each section with what it serves, asks nothing, and fits the window', async ({
    page,
  }) => {
    await openEntry(page, 'dialog');

    const entry = page.getByTestId('library-entry-dialog');
    for (const title of SECTIONS) {
      const heading = entry.getByRole('heading', { level: 2, name: title, exact: true });
      await expect(heading).toBeVisible();
      await expect(heading.locator('xpath=following-sibling::p[1]')).toHaveText(/^Serves: /);
    }
    await expect(page.getByTestId('choices-for-you')).toHaveCount(0);
    await expectLaidOut(page, size, 'the dialog entry');
  });

  test('each width is its step, capped by the window, and Escape closes it', async ({ page }) => {
    await openEntry(page, 'dialog');
    const { width } = page.viewportSize()!;

    for (const [step, px] of Object.entries(STEPS)) {
      const window = await openDialog(page, size, `Open the ${step} dialog`, step);
      const box = (await window.boundingBox())!;
      expect(box.width, `the ${step} dialog's width`).toBeCloseTo(
        Math.min(px, width - 2 * GUTTER),
        0,
      );
      await inTheWindow(size).expectInside(window, `the ${step} dialog`);

      await page.keyboard.press('Escape');
      await expect(window).toBeHidden();
      await expect(opener(page, `Open the ${step} dialog`)).toBeFocused();
    }
    await expect(
      readOut(page, 'Broad, 60rem: a list beside what it gathers (Export vendors)'),
    ).toHaveText('Last: Closed, nothing saved');
  });

  test('only the body scrolls: the title and actions stay in view, and nothing is clipped', async ({
    page,
  }) => {
    if (!size.phone) await page.setViewportSize({ width: 1280, height: 800 });
    await openEntry(page, 'dialog');
    const proposed = page.getByRole('region', { name: LONG });
    await inTheWindow(size).press(proposed.getByRole('button'));
    const window = dialogWindow(page, 'body');
    await expect(window).toBeVisible();

    const body = page.getByTestId('library-body-body');
    const title = window.getByRole('heading', { name: 'Change reviewers' });
    const save = page.getByTestId('library-body-submit-button');
    await expect(page.getByTestId('library-body-shade-top')).toHaveCount(0);
    await expect(page.getByTestId('library-body-shade-bottom')).toBeVisible();

    await scrollBody(body, 'bottom');
    await expect(page.getByTestId('library-body-shade-top')).toBeVisible();
    await expect(page.getByTestId('library-body-shade-bottom')).toHaveCount(0);
    for (const [part, what] of [
      [title, 'the title'],
      [page.getByTestId('library-body-close-button'), 'the close'],
      [save, 'Save'],
      [page.getByTestId('library-body-cancel-button'), 'Cancel'],
    ] as const) {
      await expect(part, `${what} stays in view`).toBeInViewport({ ratio: 1 });
    }
    await expect(window.getByText(/Each application is dealt/)).not.toBeInViewport();
    await expectNothingClipped(body, 'the 150 people');

    const frame = await window.evaluate((el) => ({
      radius: getComputedStyle(el).borderTopRightRadius,
      scrolls: el.scrollHeight > el.clientHeight,
    }));
    expect(frame).toEqual({ radius: '10px', scrolls: false });
    const [titleBox, bodyBox, saveBox] = await Promise.all(
      [title, body, save].map(async (part) => (await part.boundingBox())!),
    );
    expect(bodyBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
    expect(saveBox.y).toBeGreaterThanOrEqual(bodyBox.y + bodyBox.height);

    const viewport = page.viewportSize()!;
    if (size.phone) {
      expect((await window.boundingBox())!.height).toBeCloseTo(
        viewport.height - 2 * LONG_DIALOG_GUTTER_PX,
        0,
      );
    }

    await inTheWindow(size).press(page.getByTestId('library-body-cancel-button'));
    await expect(window).toBeHidden();
    await expect(readOut(page, LONG)).toHaveText('Last: Closed, nothing saved');
  });

  test('a short dialog scrolls whole inside its frame: its close stays, and its corners', async ({
    page,
  }) => {
    await openEntry(page, 'dialog');
    const short = page.getByRole('region', { name: SHORT });
    await inTheWindow(size).press(short.getByRole('button'));
    const window = dialogWindow(page, 'window');
    await expect(window).toBeVisible();

    const scroller = page.getByTestId('library-window-scroll');
    await expect(page.getByTestId('library-window-submit-button')).not.toBeInViewport();
    await expect(page.getByTestId('library-window-shade-top')).toHaveCount(0);
    await expect(page.getByTestId('library-window-shade-bottom')).toBeVisible();

    await scrollBody(scroller, 'bottom');
    await expect(window.getByRole('heading', { name: 'Change reviewers' })).not.toBeInViewport();
    await expect(page.getByTestId('library-window-submit-button')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('library-window-close-button')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('library-window-shade-top')).toBeVisible();
    await expect(page.getByTestId('library-window-shade-bottom')).toHaveCount(0);
    await expect(page.getByTestId('library-window-body')).toHaveCount(0);

    const frame = await window.evaluate((el) => ({
      radius: getComputedStyle(el).borderTopRightRadius,
      scrolls: el.scrollHeight > el.clientHeight,
      scrolled: el.scrollTop,
    }));
    expect(frame).toEqual({ radius: '10px', scrolls: false, scrolled: 0 });

    await inTheWindow(size).press(page.getByTestId('library-window-close-button'));
    await expect(window).toBeHidden();
  });

  test("a short list that fits its content ends under Done; without that, a long dialog fills a phone's window", async ({
    page,
  }) => {
    await openEntry(page, 'dialog');
    const viewport = page.viewportSize()!;
    let window = await openDialog(page, size, 'Choose what leads', 'fits');

    const [windowBox, doneBox] = await Promise.all([
      window.boundingBox(),
      page.getByTestId('library-fits-done').boundingBox(),
    ]);
    expect(windowBox!.y + windowBox!.height - (doneBox!.y + doneBox!.height)).toBeCloseTo(
      ACTIONS_INSET_PX + WINDOW_INSET_PX,
      0,
    );
    expect(windowBox!.height).toBeLessThan(viewport.height - 2 * LONG_DIALOG_GUTTER_PX - 1);
    expect(
      await page
        .getByTestId('library-fits-body')
        .evaluate((el) => el.scrollHeight - el.clientHeight),
      'its six ticks all show',
    ).toBeLessThanOrEqual(1);
    await inTheWindow(size).press(page.getByTestId('library-fits-done'));
    await expect(window).toBeHidden();
    await expect(readOut(page, 'As tall as its list on a phone, up to the window')).toHaveText(
      'Last: Chose 2 of 6',
    );

    window = await openDialog(page, size, /^Remove /, 'destructive');
    await expect(page.getByTestId('library-destructive-body')).toHaveCount(1);
    const height = (await window.boundingBox())!.height;
    if (size.phone) expect(height).toBeCloseTo(viewport.height - 2 * LONG_DIALOG_GUTTER_PX, 0);
    else expect(height).toBeLessThan(viewport.height * 0.8 - 1);
    await page.keyboard.press('Escape');
    await expect(window).toBeHidden();
  });

  test('the tray stays pinned above the actions, and scrolls inside itself past its cap', async ({
    page,
  }) => {
    await openEntry(page, 'dialog');
    const window = await openDialog(page, size, 'Choose reviewers, with a tray', 'tray');
    const tray = page.getByTestId('library-tray-tray');
    await expect(page.getByTestId('library-tray-count')).toHaveText('Chosen: 12 people of 150');

    await inTheWindow(size).press(window.getByRole('button', { name: 'Choose everyone' }));
    await expect(page.getByTestId('library-tray-count')).toHaveText('Chosen: 150 people of 150');
    const { height } = page.viewportSize()!;
    const cap = await tray.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      scrolls: el.scrollHeight > el.clientHeight,
    }));
    expect(cap.height).toBeLessThanOrEqual(height * 0.4 + 0.5);
    expect(cap.scrolls).toBe(true);

    await scrollBody(page.getByTestId('library-tray-body'), 'bottom');
    await expect(tray).toBeInViewport();
    await expect(page.getByTestId('library-tray-submit-button')).toBeInViewport({ ratio: 1 });
    await expectNothingClipped(page.getByTestId('library-tray-body'), 'the tray dialog body');

    await inTheWindow(size).press(page.getByTestId('library-tray-submit-button'));
    await expect(window).toBeHidden();
    await expect(readOut(page, 'The chosen, pinned above the actions')).toHaveText(
      'Last: Saved 150 people',
    );
  });

  test("Manage market's sample invites in the dialog's words: a row with its own Cancel", async ({
    page,
  }) => {
    await openEntry(page, 'dialog');
    const window = await openDialog(page, size, 'Manage market', 'several');
    const press = inTheWindow(size).press;
    const invite = window.getByRole('button', { name: 'Invite someone', exact: true });
    const field = window.getByRole('textbox', { name: 'Email of the person to invite' });
    const send = window.getByRole('button', { name: 'Send invitation', exact: true });
    const cancel = window.getByRole('button', { name: 'Cancel', exact: true });
    await expect(field).toHaveCount(0);

    await press(invite);
    await expect(invite).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('placeholder', 'Email address');
    const role = window.getByRole('combobox', { name: 'Their role' });
    await expect(role.getByRole('option')).toHaveText(['Admin', 'Editor', 'Viewer']);
    await expect(role).toHaveValue('editor');
    await expect(
      window.getByText(
        'They get an email, and join once they accept it signed in with this address.',
      ),
    ).toBeVisible();
    await expect(send).toBeDisabled();
    const [sendBox, cancelBox] = await Promise.all([send.boundingBox(), cancel.boundingBox()]);
    expect(cancelBox!.y, 'Cancel is beside Send invitation').toBeCloseTo(sendBox!.y, 0);
    const [fieldBox, roleBox] = await Promise.all([field.boundingBox(), role.boundingBox()]);
    if (size.phone) {
      expect(roleBox!.y, 'the role takes a line under the field').toBeGreaterThanOrEqual(
        fieldBox!.y + fieldBox!.height,
      );
    } else {
      expect(roleBox!.y, 'the role is on the line of the field').toBeCloseTo(fieldBox!.y, 0);
    }
    await expectNothingClipped(page.getByTestId('library-several-body'), 'the invite row');

    await field.fill('someone.new@example.com');
    expect(
      await field.evaluate((el) => el.scrollWidth - el.clientWidth),
      'none of the address is scrolled out of the field',
    ).toBeLessThanOrEqual(0);
    await role.selectOption('viewer');
    await press(send);
    await expect(field).toHaveValue('');
    await expect(role).toHaveValue('editor');
    await expect(readOut(page, 'Several actions, no footer')).toHaveText(
      'Last: Invited someone.new@example.com as Viewer',
    );

    await field.fill('someone.else@example.com');
    await press(cancel);
    await expect(field).toHaveCount(0);
    await expect(invite).toBeFocused();
    await press(invite);
    await expect(field).toHaveValue('');
    await expect(window).toBeVisible();

    await field.fill('someone.else@example.com');
    await page.keyboard.press('Escape');
    await expect(window).toBeHidden();
    await openDialog(page, size, 'Manage market', 'several');
    await expect(invite).toBeVisible();
    await expect(field).toHaveCount(0);
  });

  for (const scroll of ['The body scrolls', 'The window scrolls']) {
    test(`every behaviour is kept when ${scroll.toLowerCase()}`, async ({ page }) => {
      await openEntry(page, 'dialog');
      const press = inTheWindow(size).press;
      await press(
        page.getByRole('group', { name: 'Scroll' }).getByRole('button', { name: scroll }),
      );
      const pinned = scroll === 'The body scrolls';

      let window = await openDialog(page, size, /^Remove /, 'destructive');
      await expect(page.getByTestId('library-destructive-cancel-button')).toBeFocused();
      await expect(page.getByTestId('library-destructive-body')).toHaveCount(pinned ? 1 : 0);
      await press(page.getByTestId('library-destructive-cancel-button'));
      await expect(window).toBeHidden();
      await expect(readOut(page, 'Destructive: opens on Cancel')).toHaveText(
        'Last: Closed, nothing saved',
      );

      window = await openDialog(page, size, 'Change the amount owed', 'error');
      await press(page.getByTestId('library-error-submit-button'));
      const error = page.getByTestId('library-error-error');
      await expect(error).toHaveText(/offline/);
      await expect(window).toBeVisible();
      const [errorBox, actionsBox] = await Promise.all([
        error.boundingBox(),
        page.getByTestId('library-error-submit-button').boundingBox(),
      ]);
      expect(errorBox!.y + errorBox!.height).toBeLessThanOrEqual(actionsBox!.y);
      await page.keyboard.press('Escape');
      await expect(window).toBeHidden();

      window = await openDialog(page, size, 'Add an address', 'anchored');
      const top = (await window.boundingBox())!.y;
      await page.getByTestId('library-anchored-address').fill('not an address');
      await expect(page.getByTestId('library-anchored-field-error')).toBeVisible();
      expect((await window.boundingBox())!.y).toBeCloseTo(top, 0);
      await expect(page.getByTestId('library-anchored-submit-button')).toBeDisabled();
      await page.getByTestId('library-anchored-address').fill('someone.new@example.com');
      await page.getByTestId('library-anchored-address').press('Enter');
      await expect(window).toBeHidden();
      await expect(readOut(page, 'Anchored: its top holds as an error appears')).toHaveText(
        'Last: Added someone.new@example.com',
      );

      window = await openDialog(page, size, 'Name the template', 'in-flight');
      const save = page.getByTestId('library-in-flight-submit-button');
      const close = page.getByTestId('library-in-flight-close-button');
      const closeBox = await close.boundingBox();
      await press(save);
      await expect(save).toHaveText('Saving…');
      await expect(close).toBeDisabled();
      await expect(page.getByTestId('library-in-flight-cancel-button')).toBeDisabled();
      expect(await close.boundingBox(), 'its line moves nothing').toEqual(closeBox);
      expect(await disabledWithoutLine(page)).toEqual([]);
      await page.keyboard.press('Escape');
      await page.mouse.click(2, 2);
      await expect(window).toBeVisible();
      await press(page.getByTestId('library-in-flight-land'));
      await expect(window).toBeHidden();
      await expect(
        readOut(page, 'A save in flight: nothing closes it until it answers'),
      ).toHaveText('Last: Saved');

      window = await openDialog(page, size, 'Manage market', 'several');
      await expect(page.getByTestId('library-several-cancel-button')).toHaveCount(0);
      const role = window.getByRole('combobox').first();
      await role.selectOption('viewer');
      await expect(window).toBeVisible();
      await expect(readOut(page, 'Several actions, no footer')).toHaveText(
        /^Last: Changed .+ to Viewer$/,
      );
      if (pinned) {
        await scrollBody(page.getByTestId('library-several-body'), 'bottom');
        await expect(page.getByTestId('library-several-close-button')).toBeInViewport();
        await expectNothingClipped(page.getByTestId('library-several-body'), 'Manage market');
      }
      await page.keyboard.press('Escape');
      await expect(window).toBeHidden();
    });
  }
});

eachWindow('a dialog with nothing to focus', (size) => {
  test('opens on its body, and the arrow keys scroll it', async ({ page }) => {
    await openEntry(page, 'dialog');
    await openDialog(page, size, 'Read who has access', 'read');

    const body = page.getByTestId('library-read-body');
    await expect(body).toBeFocused();
    await expect(body).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByTestId('library-read-shade-top')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(opener(page, 'Read who has access')).toBeFocused();
  });
});

eachWindow('a dialog with buttons of its own and no form', (size) => {
  test('pins them at its foot, and its inner form submits alone', async ({ page }) => {
    await openEntry(page, 'dialog');
    const window = await openDialog(page, size, 'Rename and reset', 'actions');
    const panel = 'Buttons of its own, pinned at its foot, and no form';

    await expect(window.locator('form')).toHaveCount(1);
    await expect(page.getByTestId('library-actions-rename')).toBeVisible();
    await expect(
      page.getByTestId('library-actions-reset').locator('xpath=ancestor::form'),
    ).toHaveCount(0);

    await scrollBody(page.getByTestId('library-actions-body'), 'bottom');
    await expect(page.getByTestId('library-actions-done')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('library-actions-reset')).toBeInViewport({ ratio: 1 });
    await scrollBody(page.getByTestId('library-actions-body'), 'top');

    await inTheWindow(size).press(page.getByTestId('library-actions-reset'));
    await expect(window).toBeVisible();
    await window.getByRole('textbox').press('Enter');
    await expect(window).toBeVisible();
    await inTheWindow(size).press(page.getByTestId('library-actions-done'));
    await expect(window).toBeHidden();
    await expect(readOut(page, panel)).toHaveText('Last: Closed, nothing saved');
  });
});

const HEIGHTS = [
  { width: 1440, height: 900, expected: 900 * 0.8, what: '80% of a desk' },
  { width: 1280, height: 720, expected: 720 * 0.8, what: '80% of a laptop' },
  {
    width: 390,
    height: 844,
    expected: 844 - 2 * LONG_DIALOG_GUTTER_PX,
    what: 'a phone, less the gutter',
  },
  {
    width: 1280,
    height: 600,
    expected: 600 - 2 * LONG_DIALOG_GUTTER_PX,
    what: 'a short window, less the gutter',
  },
];

for (const { width, height, expected, what } of HEIGHTS) {
  test.describe(`a long dialog at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test(`measures ${what}`, async ({ page }) => {
      await openEntry(page, 'dialog');
      await page.getByRole('region', { name: LONG }).getByRole('button').click();
      const window = dialogWindow(page, 'body');
      await expect(window).toBeVisible();

      expect((await window.boundingBox())!.height).toBeCloseTo(expected, 0);
      await expect(page.getByTestId('library-body-submit-button')).toBeInViewport({ ratio: 1 });
      await expect(window.getByRole('heading', { name: 'Change reviewers' })).toBeInViewport({
        ratio: 1,
      });
    });
  });
}

test.describe('on a browser that draws classic scroll bars', () => {
  async function onClassicBars(
    { playwright, baseURL }: Pick<PlaywrightWorkerArgs, 'playwright'> & { baseURL?: string },
    drive: (page: Page) => Promise<void>,
  ) {
    await withClassicBars({ playwright, baseURL }, { width: 1280, height: 720 }, async (page) => {
      await openEntry(page, 'dialog');
      await drive(page);
    });
  }

  test('a scrolled long dialog keeps its title, actions and corners, and nothing passes its edge', async ({
    playwright,
    baseURL,
  }) => {
    await onClassicBars({ playwright, baseURL }, async (page) => {
      await page.getByRole('region', { name: LONG }).getByRole('button').click();
      const window = dialogWindow(page, 'body');
      const body = page.getByTestId('library-body-body');
      await expect(window).toBeVisible();

      await scrollBody(body, 'bottom');
      await expect(page.getByTestId('library-body-shade-top')).toBeVisible();
      for (const part of [
        window.getByRole('heading', { name: 'Change reviewers' }),
        page.getByTestId('library-body-close-button'),
        page.getByTestId('library-body-submit-button'),
        page.getByTestId('library-body-cancel-button'),
      ]) {
        await expect(part).toBeInViewport({ ratio: 1 });
      }
      expect(await barWidth(body), "the body's bar").toBe(0);
      await expectNothingClipped(body, 'the 150 people');
      expect(await window.evaluate((el) => getComputedStyle(el).borderTopRightRadius)).toBe('10px');
      const [windowBox, bodyBox] = await Promise.all([window.boundingBox(), body.boundingBox()]);
      expect(bodyBox!.x + bodyBox!.width).toBeCloseTo(windowBox!.x + windowBox!.width, 0);
    });
  });

  test('a short dialog scrolling whole keeps its corners, with no bar at its edge', async ({
    playwright,
    baseURL,
  }) => {
    await onClassicBars({ playwright, baseURL }, async (page) => {
      await page.getByRole('region', { name: SHORT }).getByRole('button').click();
      const window = dialogWindow(page, 'window');
      const scroller = page.getByTestId('library-window-scroll');
      await expect(window).toBeVisible();

      await scrollBody(scroller, 'bottom');
      expect(await barWidth(scroller), "the scroller's bar").toBe(0);
      await expectNothingClipped(scroller, 'the 150 people');
      expect(await window.evaluate((el) => getComputedStyle(el).borderTopRightRadius)).toBe('10px');
    });
  });
});
