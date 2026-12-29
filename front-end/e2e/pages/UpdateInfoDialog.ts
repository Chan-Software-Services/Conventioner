import type { Locator, Page } from '@playwright/test';

export class UpdateInfoDialog {
  readonly page: Page;

  readonly openButton: Locator;
  readonly window: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;
  readonly essentials: Locator;
  readonly essentialsNote: Locator;

  constructor(page: Page) {
    this.page = page;
    this.openButton = page.getByTestId('vendors-detail-update-info');
    this.window = page.getByTestId('update-info-window');
    this.saveButton = page.getByTestId('update-info-submit-button');
    this.cancelButton = page.getByTestId('update-info-cancel-button');
    this.essentials = page.getByTestId('update-info-essentials');
    this.essentialsNote = page.getByTestId('update-info-essentials-note');
  }

  async open(): Promise<void> {
    await this.openButton.click();
    await this.window.waitFor();
  }

  input(key: string): Locator {
    return this.page.getByTestId(`update-info-input-${key}`);
  }

  essential(name: string): Locator {
    return this.page.getByTestId(`update-info-essential-${name}`);
  }

  theirs(key: string): Locator {
    return this.page.getByTestId(`update-info-theirs-${key}`);
  }

  updated(key: string): Locator {
    return this.page.getByTestId(`update-info-updated-${key}`);
  }

  async useTheirs(key: string): Promise<void> {
    await this.page.getByTestId(`update-info-use-theirs-${key}`).click();
  }

  async save(): Promise<void> {
    await this.saveButton.click();
    await this.window.waitFor({ state: 'detached' });
  }
}
