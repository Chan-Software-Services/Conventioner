import type { Locator } from '@playwright/test';

export const optionLabel = (option: Locator): Locator => option.getByTestId(/-option-label$/);

export const chipLabel = (chip: Locator): Locator => chip.getByTestId(/-chip-label$/);

export const groupLabels = (list: Locator): Locator => list.getByTestId(/-group-label$/);

export const activeOption = (list: Locator): Locator => list.locator('[data-active="true"]');
