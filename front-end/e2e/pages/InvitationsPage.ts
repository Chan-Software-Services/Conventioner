import { expect, type Locator, type Page } from '@playwright/test';

export class InvitationsPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly loading: Locator;
  readonly none: Locator;
  readonly readFailed: Locator;
  readonly retryButton: Locator;
  readonly rows: Locator;
  readonly waitingLine: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByTestId('invitations-heading');
    this.loading = page.getByTestId('invitations-loading');
    this.none = page.getByTestId('invitations-none');
    this.readFailed = page.getByTestId('invitations-read-failed');
    this.retryButton = page.getByTestId('invitations-retry');
    this.rows = page.getByTestId('invitation-row');
    this.waitingLine = page.getByTestId('markets-invitations-waiting');
  }

  async goto(): Promise<void> {
    await this.page.goto('/invitations');
    await this.waitForRead();
  }

  async waitForRead(): Promise<void> {
    await expect(this.heading).toBeVisible();
    await expect(this.loading).toBeHidden();
  }

  row(targetName: string): Locator {
    return this.rows.filter({
      has: this.page.getByTestId('invitation-sentence').filter({ hasText: targetName }),
    });
  }

  sentence(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-sentence');
  }

  until(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-until');
  }

  acceptButton(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-accept');
  }

  declineButton(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-decline');
  }

  outcome(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-outcome');
  }

  openLink(targetName: string): Locator {
    return this.row(targetName).getByTestId('invitation-open');
  }

  async accept(targetName: string): Promise<void> {
    await this.acceptButton(targetName).click();
    await expect(this.outcome(targetName)).toBeVisible();
  }

  async decline(targetName: string): Promise<void> {
    await this.declineButton(targetName).click();
    await expect(this.outcome(targetName)).toBeVisible();
  }
}
