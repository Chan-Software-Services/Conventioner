import type { Locator, Page } from '@playwright/test';
import { vendorPagePath } from '../helpers/marketScreens';
import { ChoiceField } from './ChoiceField';

export class VendorPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async goto(marketSlug: string) {
    await this.page.goto(vendorPagePath(marketSlug));
    await this.page
      .getByTestId('vendor-page-market-name')
      .or(this.page.getByTestId('page-not-found'))
      .or(this.page.getByTestId('vendor-page-load-failed'))
      .waitFor();
  }

  async renderedText(slug: string): Promise<string> {
    await this.page.goto(vendorPagePath(slug));
    await this.page.waitForLoadState('networkidle');
    const text = (await this.page.locator('body').innerText()).trim();
    return text.split(slug).join('<slug>');
  }

  get marketName(): Locator {
    return this.page.getByTestId('vendor-page-market-name');
  }

  get dates(): Locator {
    return this.page.getByTestId('vendor-page-dates');
  }

  get mapLink(): Locator {
    return this.page.getByTestId('vendor-page-map-link');
  }

  get notFound(): Locator {
    return this.page.getByTestId('vendor-page-not-found');
  }

  get loadFailed(): Locator {
    return this.page.getByTestId('vendor-page-load-failed');
  }

  get retryButton(): Locator {
    return this.page.getByTestId('vendor-page-retry-button');
  }

  get emailStep(): Locator {
    return this.page.getByTestId('vendor-sign-in-email-step');
  }

  get emailInput(): Locator {
    return this.page.getByTestId('vendor-sign-in-email-input');
  }

  get requestButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-request-btn');
  }

  get codeStep(): Locator {
    return this.page.getByTestId('vendor-sign-in-code-step');
  }

  get codeInstruction(): Locator {
    return this.page.getByTestId('vendor-sign-in-code-instruction');
  }

  get codeInput(): Locator {
    return this.page.getByTestId('vendor-sign-in-code-input');
  }

  get verifyButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-verify-btn');
  }

  get resendButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-resend-btn');
  }

  get differentEmailButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-back-btn');
  }

  get sendNewCodeButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-send-new-code-btn');
  }

  get error(): Locator {
    return this.page.getByTestId('vendor-sign-in-error');
  }

  get rememberMe(): Locator {
    return this.page.getByTestId('vendor-sign-in-remember-me');
  }

  async requestCode(email: string) {
    await this.emailInput.fill(email);
    await this.requestButton.click();
    await this.codeInput.waitFor({ timeout: 5000 });
  }

  async enterCode(code: string) {
    await this.codeInput.fill(code);
    await this.verifyButton.click();
  }

  async signIn(email: string, code: string) {
    await this.requestCode(email);
    await this.enterCode(code);
    await this.signedInAs.waitFor({ timeout: 10000 });
  }

  get signedInAs(): Locator {
    return this.page.getByTestId('vendor-page-signed-in-as');
  }

  get status(): Locator {
    return this.page.getByTestId('vendor-page-status');
  }

  get seats(): Locator {
    return this.page.getByTestId('vendor-page-seats');
  }

  get answers(): Locator {
    return this.page.getByTestId('vendor-page-answers');
  }

  answer(key: string): Locator {
    return this.page.getByTestId(`vendor-page-answer-${key}`);
  }

  get info(): Locator {
    return this.page.getByTestId('vendor-page-info');
  }

  get noVendor(): Locator {
    return this.page.getByTestId('vendor-page-no-vendor');
  }

  get applyButton(): Locator {
    return this.page.getByTestId('vendor-page-apply-btn');
  }

  get editButton(): Locator {
    return this.page.getByTestId('vendor-page-edit-btn');
  }

  get signOutButton(): Locator {
    return this.page.getByTestId('vendor-page-sign-out-btn');
  }

  async gotoWithDoorCode(marketSlug: string, code: string) {
    await this.page.goto(`${vendorPagePath(marketSlug)}?door=${encodeURIComponent(code)}`);
    await this.marketName.or(this.page.getByTestId('page-not-found')).waitFor();
  }

  get doorCodeHeld(): Locator {
    return this.page.getByTestId('vendor-page-door-held');
  }

  get checkIn(): Locator {
    return this.page.getByTestId('vendor-check-in');
  }

  get todayCard(): Locator {
    return this.page.getByTestId('vendor-check-in-today');
  }

  get otherDays(): Locator {
    return this.page.getByTestId('vendor-check-in-other-days');
  }

  get doorCodeInput(): Locator {
    return this.page.getByTestId('vendor-check-in-code-input');
  }

  get checkInButton(): Locator {
    return this.page.getByTestId('vendor-check-in-btn');
  }

  get checkedIn(): Locator {
    return this.page.getByTestId('vendor-check-in-done');
  }

  get undoButton(): Locator {
    return this.page.getByTestId('vendor-check-in-undo-btn');
  }

  get checkInError(): Locator {
    return this.page.getByTestId('vendor-check-in-error');
  }

  get checkInNotice(): Locator {
    return this.page.getByTestId('vendor-check-in-notice');
  }

  async checkInWith(code: string) {
    await this.doorCodeInput.fill(code);
    await this.checkInButton.click();
  }

  get checkOutCodeInput(): Locator {
    return this.page.getByTestId('vendor-check-out-code-input');
  }

  get checkOutButton(): Locator {
    return this.page.getByTestId('vendor-check-out-btn');
  }

  get checkedOut(): Locator {
    return this.page.getByTestId('vendor-check-out-done');
  }

  get undoCheckOutButton(): Locator {
    return this.page.getByTestId('vendor-check-out-undo-btn');
  }

  async checkOutWith(code: string) {
    await this.checkOutCodeInput.fill(code);
    await this.checkOutButton.click();
  }

  get atTheDoor(): Locator {
    return this.page.getByTestId('vendor-check-in-at-door');
  }

  get selfCheckInOff(): Locator {
    return this.page.getByTestId('vendor-self-check-in-off');
  }

  get record(): Locator {
    return this.page.getByTestId('vendor-check-in-record');
  }

  get recordSeats(): Locator {
    return this.page.getByTestId('vendor-check-in-record-seat');
  }

  get form(): Locator {
    return this.page.getByTestId('apply-form');
  }

  input(key: string): Locator {
    return this.page.getByTestId(`apply-input-${key}`);
  }

  async fillField(key: string, value: string) {
    await this.input(key).fill(value);
  }

  longQuestion(key: string): ChoiceField {
    return new ChoiceField(this.page, `apply-input-${key}`);
  }

  fieldError(key: string): Locator {
    return this.page.getByTestId(`apply-error-${key}`);
  }

  get submitButton(): Locator {
    return this.page.getByTestId('apply-submit-button');
  }

  async submit() {
    await this.submitButton.click();
  }

  get cancelButton(): Locator {
    return this.page.getByTestId('apply-cancel-button');
  }

  get formError(): Locator {
    return this.page.getByTestId('apply-error');
  }

  get reloadButton(): Locator {
    return this.page.getByTestId('apply-reload-button');
  }

  get essentialFields(): Locator {
    return this.page.getByTestId('apply-essential-fields');
  }

  get essentialEmail(): Locator {
    return this.page.getByTestId('apply-essential-email');
  }

  get fullNameInput(): Locator {
    return this.page.getByTestId('apply-essential-full-name-input');
  }

  get preferredNameInput(): Locator {
    return this.page.getByTestId('apply-essential-preferred-name-input');
  }

  get businessNameInput(): Locator {
    return this.page.getByTestId('apply-essential-business-name-input');
  }

  dateRow(date: string): Locator {
    return this.page.getByTestId(`apply-essential-tier-day-${date}`);
  }

  notAvailableCheckbox(date: string): Locator {
    return this.page.getByTestId(`apply-essential-unavailable-${date}`);
  }

  dateLabel(date: string): Locator {
    return this.dateRow(date).getByTestId('apply-essential-tier-day-label');
  }

  tierCheckbox(date: string, tier: string): Locator {
    return this.page.getByTestId(`apply-essential-tier-${date}-${tier}`);
  }

  tableChoiceRadio(value: 'full' | 'half' | 'either'): Locator {
    return this.page.getByTestId(`apply-essential-table-choice-${value}`);
  }

  get tableShareEmailInput(): Locator {
    return this.page.getByTestId('apply-essential-table-share-email-input');
  }

  get maxDatesInput(): Locator {
    return this.page.getByTestId('apply-essential-max-dates-input');
  }

  sectionRankName(index: number): Locator {
    return this.page.getByTestId(`apply-essential-section-rank-name-${index}`);
  }

  sectionRankUp(index: number): Locator {
    return this.page.getByTestId(`apply-essential-section-rank-up-${index}`);
  }

  sectionRankDown(index: number): Locator {
    return this.page.getByTestId(`apply-essential-section-rank-down-${index}`);
  }
}
