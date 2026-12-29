import type { Locator, Page } from '@playwright/test';
import { ReviewerChooser } from './ReviewerChooser';

export class OpenApplicationsDialog {
  readonly page: Page;

  readonly opener: Locator;
  readonly dialog: Locator;
  readonly confirm: Locator;
  readonly cancel: Locator;
  readonly error: Locator;
  readonly chooser: ReviewerChooser;
  readonly leads: Locator;
  readonly rejections: Locator;
  readonly changeReviewSetup: Locator;

  constructor(page: Page) {
    this.page = page;
    this.opener = page.getByTestId('phase-transition-applications');
    this.dialog = page.getByTestId('open-applications-window');
    this.confirm = page.getByTestId('open-applications-submit-button');
    this.cancel = page.getByTestId('open-applications-cancel-button');
    this.error = page.getByTestId('open-applications-error');
    this.chooser = new ReviewerChooser(this.dialog);
    this.leads = this.dialog.getByTestId('open-applications-leads');
    this.rejections = this.dialog.getByTestId('open-applications-rejections');
    this.changeReviewSetup = this.dialog.getByTestId('open-applications-change-review-setup');
  }

  async start(): Promise<void> {
    await this.opener.click();
    await this.dialog.waitFor();
  }

  async openWith(...emails: string[]): Promise<void> {
    await this.start();
    await this.chooser.choose(...emails);
    await this.confirm.click();
    await this.dialog.waitFor({ state: 'hidden' });
  }
}
