import type { Locator, Page } from '@playwright/test';

export class EmailVerificationPage {
  readonly page: Page;

  readonly errorMessage: Locator;
  readonly successMessage: Locator;
  readonly redirecting: Locator;
  readonly resendForm: Locator;
  readonly emailInput: Locator;
  readonly emailError: Locator;
  readonly resendButton: Locator;
  readonly resentMessage: Locator;
  readonly backLink: Locator;

  constructor(page: Page) {
    this.page = page;
    this.errorMessage = page.getByTestId('email-verification-error-message');
    this.successMessage = page.getByTestId('email-verification-success-message');
    this.redirecting = page.getByTestId('email-verification-redirecting');
    this.resendForm = page.getByTestId('email-verification-resend-form');
    this.emailInput = page.getByTestId('email-verification-email-input');
    this.emailError = page.getByTestId('email-verification-email-error');
    this.resendButton = page.getByTestId('email-verification-resend-button');
    this.resentMessage = page.getByTestId('email-verification-resent-message');
    this.backLink = page.getByTestId('email-verification-back-link');
  }

  async goto(token: string): Promise<void> {
    await this.page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
  }

  async sendTheLinkAgain(address: string): Promise<void> {
    await this.emailInput.fill(address);
    await this.resendButton.click();
  }
}
