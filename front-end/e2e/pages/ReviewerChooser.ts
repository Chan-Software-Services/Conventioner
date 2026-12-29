import type { Locator } from '@playwright/test';

export class ReviewerChooser {
  readonly root: Locator;
  readonly field: Locator;
  readonly list: Locator;
  readonly options: Locator;
  readonly more: Locator;
  readonly chips: Locator;

  constructor(scope: Locator) {
    this.root = scope.getByTestId('reviewer-picker');
    this.field = this.root.getByTestId('reviewer-picker-input');
    this.list = this.root.getByTestId('reviewer-picker-list');
    this.options = this.root.getByTestId('reviewer-picker-option');
    this.more = this.root.getByTestId('reviewer-picker-more');
    this.chips = this.root.getByTestId('reviewer-picker-chip');
  }

  chip(email: string): Locator {
    return this.chips.filter({ hasText: email });
  }

  removeButton(email: string): Locator {
    return this.chip(email).getByTestId('reviewer-picker-chip-remove');
  }

  option(email: string): Locator {
    return this.options.and(this.root.locator(`[data-value="${email}"]`));
  }

  async choose(...emails: string[]): Promise<void> {
    for (const email of emails) {
      await this.field.fill(email);
      await this.option(email).waitFor();
      await this.field.press('Enter');
      await this.chip(email).waitFor();
    }
  }

  async remove(...emails: string[]): Promise<void> {
    for (const email of emails) {
      await this.removeButton(email).click();
      await this.chip(email).waitFor({ state: 'detached' });
    }
  }
}
