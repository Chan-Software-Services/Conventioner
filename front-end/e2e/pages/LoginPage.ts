import type { Locator, Page } from '@playwright/test';

export class LoginPage {
  readonly page: Page;

  readonly tabLogin: Locator;
  readonly tabRegister: Locator;
  readonly tabOtp: Locator;

  readonly fieldBoxes: Locator;

  readonly loginForm: Locator;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly togglePassword: Locator;
  readonly errorMessage: Locator;
  readonly successMessage: Locator;
  readonly errorForgotPasswordLink: Locator;
  readonly resendVerificationButton: Locator;
  readonly submitButton: Locator;
  readonly forgotPasswordLink: Locator;
  readonly rememberMe: Locator;

  readonly registerForm: Locator;
  readonly registerEmailInput: Locator;
  readonly registerPasswordInput: Locator;
  readonly registerPasswordConfirmInput: Locator;
  readonly registerTogglePassword: Locator;
  readonly registerErrorMessage: Locator;
  readonly registerSuccessMessage: Locator;
  readonly registerSubmitButton: Locator;

  readonly otpForm: Locator;
  readonly otpEmailInput: Locator;
  readonly otpCodeInput: Locator;
  readonly otpErrorMessage: Locator;
  readonly otpSuccessMessage: Locator;
  readonly otpResendVerificationButton: Locator;
  readonly otpSubmitButton: Locator;
  readonly otpDifferentEmailButton: Locator;
  readonly otpRememberMe: Locator;

  constructor(page: Page) {
    this.page = page;

    this.tabLogin = page.getByTestId('login-tab-login');
    this.tabRegister = page.getByTestId('login-tab-register');
    this.tabOtp = page.getByTestId('login-tab-otp');

    this.fieldBoxes = page.getByTestId('login-field-box');

    this.loginForm = page.getByTestId('login-form');
    this.emailInput = page.getByTestId('login-email-input');
    this.passwordInput = page.getByTestId('login-password-input');
    this.togglePassword = page.getByTestId('login-toggle-password');
    this.errorMessage = page.getByTestId('login-error-message');
    this.successMessage = page.getByTestId('login-success-message');
    this.errorForgotPasswordLink = page.getByTestId('login-error-forgot-password-link');
    this.resendVerificationButton = page.getByTestId('login-resend-verification-button');
    this.submitButton = page.getByTestId('login-submit-button');
    this.forgotPasswordLink = page.getByTestId('login-forgot-password-link');
    this.rememberMe = page.getByTestId('login-remember-me');

    this.registerForm = page.getByTestId('login-register-form');
    this.registerEmailInput = page.getByTestId('login-register-email-input');
    this.registerPasswordInput = page.getByTestId('login-register-password-input');
    this.registerPasswordConfirmInput = page.getByTestId('login-register-password-confirm-input');
    this.registerTogglePassword = page.getByTestId('login-register-toggle-password');
    this.registerErrorMessage = page.getByTestId('login-register-error-message');
    this.registerSuccessMessage = page.getByTestId('login-register-success-message');
    this.registerSubmitButton = page.getByTestId('login-register-submit-button');

    this.otpForm = page.getByTestId('login-otp-form');
    this.otpEmailInput = page.getByTestId('login-otp-email-input');
    this.otpCodeInput = page.getByTestId('login-otp-code-input');
    this.otpErrorMessage = page.getByTestId('login-otp-error-message');
    this.otpSuccessMessage = page.getByTestId('login-otp-success-message');
    this.otpResendVerificationButton = page.getByTestId('login-otp-resend-verification-button');
    this.otpSubmitButton = page.getByTestId('login-otp-submit-button');
    this.otpDifferentEmailButton = page.getByTestId('login-otp-different-email-button');
    this.otpRememberMe = page.getByTestId('login-otp-remember-me');
  }

  async goto(): Promise<void> {
    await this.page.goto('/login');
  }

  async switchToLogin(): Promise<void> {
    await this.tabLogin.click();
  }

  async switchToRegister(): Promise<void> {
    await this.tabRegister.click();
  }

  async switchToOtp(): Promise<void> {
    await this.tabOtp.click();
  }

  async fillEmail(email: string): Promise<void> {
    await this.emailInput.fill(email);
  }

  async fillPassword(password: string): Promise<void> {
    await this.passwordInput.fill(password);
  }

  async clickSubmit(): Promise<void> {
    await this.submitButton.click();
  }

  async login(email: string, password: string): Promise<void> {
    await this.goto();
    await this.signIn(email, password);
  }

  async signIn(email: string, password: string): Promise<void> {
    await this.fillEmail(email);
    await this.fillPassword(password);
    await this.clickSubmit();
  }

  async waitForMarkets(): Promise<void> {
    await this.page.waitForURL((url) => url.pathname === '/markets', { timeout: 10000 });
  }

  async signInToMarkets(email: string, password: string): Promise<void> {
    const answered = (path: string) =>
      this.page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === path && response.request().method() === 'GET',
        { timeout: 10000 },
      );
    await this.goto();
    await this.fillEmail(email);
    await this.fillPassword(password);
    const reads = Promise.all([
      answered('/api/markets'),
      answered('/api/organizations'),
      answered('/api/invitations'),
    ]);
    reads.catch(() => undefined);
    await this.clickSubmit();
    await this.waitForMarkets();
    await reads;
  }
}
