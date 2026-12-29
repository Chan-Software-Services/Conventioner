import type { Locator, Page } from '@playwright/test';
import { PersonChooser } from './PersonChooser';

export class FollowUpDialog {
  readonly page: Page;

  readonly dialog: Locator;
  readonly chooser: PersonChooser;
  readonly owner: Locator;
  readonly note: Locator;
  readonly submit: Locator;

  constructor(page: Page) {
    this.page = page;
    this.dialog = page.getByTestId('follow-up-window');
    this.chooser = new PersonChooser(page, 'follow-up-owner');
    this.owner = this.chooser.field;
    this.note = page.getByTestId('follow-up-note');
    this.submit = page.getByTestId('follow-up-submit-button');
  }

  async confirm(): Promise<void> {
    await this.submit.click();
    await this.dialog.waitFor({ state: 'hidden' });
  }
}
