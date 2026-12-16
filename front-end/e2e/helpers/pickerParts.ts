import type { Locator } from '@playwright/test';

/**
 * The parts of a `SearchPicker`'s rows and chips, found by the test ids they carry. Each is
 * prefixed by the picker's own test id, so a spec names the part and not the picker it sits in.
 */

/** The words on a row of the picker's list. */
export const optionLabel = (option: Locator): Locator => option.getByTestId(/-option-label$/);

/** The words on a chip of a picker of several. */
export const chipLabel = (chip: Locator): Locator => chip.getByTestId(/-chip-label$/);

/** The headings over the groups of a picker's list. */
export const groupLabels = (list: Locator): Locator => list.getByTestId(/-group-label$/);

/** The row the keys or the pointer are on: at most one at a time. */
export const activeOption = (list: Locator): Locator => list.locator('[data-active="true"]');
