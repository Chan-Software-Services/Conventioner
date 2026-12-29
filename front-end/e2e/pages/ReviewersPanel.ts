import type { Locator, Page } from '@playwright/test';
import { ReviewerChooser } from './ReviewerChooser';

export class ReviewersPanel {
  readonly page: Page;

  readonly panel: Locator;
  readonly line: Locator;
  readonly more: Locator;
  readonly none: Locator;
  readonly unable: Locator;
  readonly unableFolded: Locator;
  readonly change: Locator;
  readonly dialog: Locator;
  readonly chooser: ReviewerChooser;
  readonly save: Locator;
  readonly cancel: Locator;
  readonly closeControl: Locator;
  readonly error: Locator;
  readonly all: Locator;
  readonly allPeople: Locator;
  readonly allClose: Locator;

  constructor(page: Page) {
    this.page = page;
    this.panel = page.getByTestId('reviewers');
    this.line = page.getByTestId('reviewers-line');
    this.more = page.getByTestId('reviewers-line-more');
    this.none = page.getByTestId('reviewers-none');
    this.unable = page.getByTestId('reviewers-unable');
    this.unableFolded = page.getByTestId('reviewers-unable-more');
    this.change = page.getByTestId('reviewers-change');
    this.dialog = page.getByTestId('reviewers-dialog-window');
    this.chooser = new ReviewerChooser(this.dialog);
    this.save = page.getByTestId('reviewers-dialog-submit-button');
    this.cancel = page.getByTestId('reviewers-dialog-cancel-button');
    this.closeControl = page.getByTestId('reviewers-dialog-close-button');
    this.error = page.getByTestId('reviewers-dialog-error');
    this.all = page.getByTestId('reviewers-all-window');
    this.allPeople = this.all.getByTestId('reviewers-person');
    this.allClose = page.getByTestId('reviewers-all-close-button');
  }

  async choose(...emails: string[]): Promise<void> {
    await this.change.click();
    await this.dialog.waitFor();
    await this.chooser.choose(...emails);
  }

  async takeOff(...emails: string[]): Promise<void> {
    await this.change.click();
    await this.dialog.waitFor();
    await this.chooser.remove(...emails);
  }

  async submit(): Promise<void> {
    await this.save.click();
    await this.dialog.waitFor({ state: 'hidden' });
  }
}
