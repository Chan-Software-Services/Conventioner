import type { Locator, Page } from '@playwright/test';
import { vendorPagePath } from '../helpers/marketScreens';
import { ChoiceField } from './ChoiceField';

/**
 * A market's vendor page, `/<slug>/vendor` (ADR 0022, T469): signed out, the market's name and the sign-in (an
 * address, then a six-digit code mailed to it, no password); signed in, where the vendor stands
 * and their application, which Apply and Edit open as a form on the page itself.
 *
 * The back end hashes the code before storing it, so a test cannot read it from the database: a
 * test that needs a valid code seeds a challenge with a known one through
 * `createApplicantLoginChallenge()` in the seed helper.
 */
export class VendorPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /** Open the page and wait for the market to answer: its name, or "page not found". */
  async goto(marketSlug: string) {
    await this.page.goto(vendorPagePath(marketSlug));
    await this.page
      .getByTestId('vendor-page-market-name')
      .or(this.page.getByTestId('page-not-found'))
      .or(this.page.getByTestId('vendor-page-load-failed'))
      .waitFor();
  }

  /**
   * Everything a visitor is shown at `/<slug>/vendor`, as text, with the slug they typed masked out: a
   * market with no vendor page must read exactly as a slug that names nothing, so the whole page
   * is compared, not one part of it.
   */
  async renderedText(slug: string): Promise<string> {
    await this.page.goto(vendorPagePath(slug));
    await this.page.waitForLoadState('networkidle');
    const text = (await this.page.locator('body').innerText()).trim();
    return text.split(slug).join('<slug>');
  }

  get marketName(): Locator {
    return this.page.getByTestId('vendor-page-market-name');
  }

  /** The market's dates under its name, one item a date; absent for a market with none (T469). */
  get dates(): Locator {
    return this.page.getByTestId('vendor-page-dates');
  }

  /** "See the market map", to the market's own address, while the public map is open (T469). */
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

  // ── Signed out: the sign-in ──────────────────────────────────────────────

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

  /** The code step's line saying where the code went, and that only the newest works. */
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

  /** "Use a different email", back to the email step from the code step. */
  get differentEmailButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-back-btn');
  }

  /** The code step's one action once its code no longer works. */
  get sendNewCodeButton(): Locator {
    return this.page.getByTestId('vendor-sign-in-send-new-code-btn');
  }

  get error(): Locator {
    return this.page.getByTestId('vendor-sign-in-error');
  }

  /** "Remember me on this device until <date>", under the code; shown while the market has a date left. */
  get rememberMe(): Locator {
    return this.page.getByTestId('vendor-sign-in-remember-me');
  }

  /** Fill email and click request to transition to the code step. */
  async requestCode(email: string) {
    await this.emailInput.fill(email);
    await this.requestButton.click();
    await this.codeInput.waitFor({ timeout: 5000 });
  }

  async enterCode(code: string) {
    await this.codeInput.fill(code);
    await this.verifyButton.click();
  }

  /** Request a code and enter `code`, which the test has planted, then wait to be signed in. */
  async signIn(email: string, code: string) {
    await this.requestCode(email);
    await this.enterCode(code);
    await this.signedInAs.waitFor({ timeout: 10000 });
  }

  // ── Signed in ────────────────────────────────────────────────────────────

  get signedInAs(): Locator {
    return this.page.getByTestId('vendor-page-signed-in-as');
  }

  /**
   * "Submitted", or the outcome once the results are out, with the date applied on a market whose
   * vendors apply on its page.
   */
  get status(): Locator {
    return this.page.getByTestId('vendor-page-status');
  }

  /**
   * Each day's table, once the results are out, save in the market's days and once it has ended
   * after running, when the check-in section lists them.
   */
  get seats(): Locator {
    return this.page.getByTestId('vendor-page-seats');
  }

  get answers(): Locator {
    return this.page.getByTestId('vendor-page-answers');
  }

  answer(key: string): Locator {
    return this.page.getByTestId(`vendor-page-answer-${key}`);
  }

  /** "You have not applied …" with Apply, or the sentence for a market no longer taking any. */
  get info(): Locator {
    return this.page.getByTestId('vendor-page-info');
  }

  /** On a Google Form market, a signed-in address with no vendor there: which address to use. */
  get noVendor(): Locator {
    return this.page.getByTestId('vendor-page-no-vendor');
  }

  /** Opens the form, on this page, for a vendor who has not applied. */
  get applyButton(): Locator {
    return this.page.getByTestId('vendor-page-apply-btn');
  }

  /** Opens the form on the vendor's saved answers, while the market takes applications. */
  get editButton(): Locator {
    return this.page.getByTestId('vendor-page-edit-btn');
  }

  get signOutButton(): Locator {
    return this.page.getByTestId('vendor-page-sign-out-btn');
  }

  // ── Check-in, on the market's days and in the record (ADR 0022) ────────

  /** Open the page as the door's QR code does, on `?door=<code>`. */
  async gotoWithDoorCode(marketSlug: string, code: string) {
    await this.page.goto(`${vendorPagePath(marketSlug)}?door=${encodeURIComponent(code)}`);
    await this.marketName.or(this.page.getByTestId('page-not-found')).waitFor();
  }

  /** Over the sign-in, while a scanned door code waits for it. */
  get doorCodeHeld(): Locator {
    return this.page.getByTestId('vendor-page-door-held');
  }

  /** The check-in section on the market's days. */
  get checkIn(): Locator {
    return this.page.getByTestId('vendor-check-in');
  }

  /** Today's seat, on top, with Check in or when they did. */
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

  /** "Checked in at <time>", once they have. */
  get checkedIn(): Locator {
    return this.page.getByTestId('vendor-check-in-done');
  }

  get undoButton(): Locator {
    return this.page.getByTestId('vendor-check-in-undo-btn');
  }

  get checkInError(): Locator {
    return this.page.getByTestId('vendor-check-in-error');
  }

  /** What a scanned code came to when it checked nobody in. */
  get checkInNotice(): Locator {
    return this.page.getByTestId('vendor-check-in-notice');
  }

  /** Type the door code under the QR code, and check in. */
  async checkInWith(code: string) {
    await this.doorCodeInput.fill(code);
    await this.checkInButton.click();
  }

  // ── Check-out, and the market's self check-in switch (T496) ────────────

  /** The door code field of the check-out, under "Checked in at <time>". */
  get checkOutCodeInput(): Locator {
    return this.page.getByTestId('vendor-check-out-code-input');
  }

  get checkOutButton(): Locator {
    return this.page.getByTestId('vendor-check-out-btn');
  }

  /** "Checked out at <time>", once they have. */
  get checkedOut(): Locator {
    return this.page.getByTestId('vendor-check-out-done');
  }

  /** The one Undo of a checked-out day, which undoes the check-out. */
  get undoCheckOutButton(): Locator {
    return this.page.getByTestId('vendor-check-out-undo-btn');
  }

  /** Type the door code under the QR code, and check out. */
  async checkOutWith(code: string) {
    await this.checkOutCodeInput.fill(code);
    await this.checkOutButton.click();
  }

  /** While the switch is off: who checks them in or out, in place of the card's controls. */
  get atTheDoor(): Locator {
    return this.page.getByTestId('vendor-check-in-at-door');
  }

  /** What a door code scanned while the switch is off is answered with. */
  get selfCheckInOff(): Locator {
    return this.page.getByTestId('vendor-self-check-in-off');
  }

  /** Once the market has ended: each seat, and when they checked in and out. */
  get record(): Locator {
    return this.page.getByTestId('vendor-check-in-record');
  }

  get recordSeats(): Locator {
    return this.page.getByTestId('vendor-check-in-record-seat');
  }

  // ── The application form, open on the page ──────────────────────────────

  get form(): Locator {
    return this.page.getByTestId('apply-form');
  }

  input(key: string): Locator {
    return this.page.getByTestId(`apply-input-${key}`);
  }

  async fillField(key: string, value: string) {
    await this.input(key).fill(value);
  }

  /** A question of more than 12 options, which is a field to type in (`LongQuestion`). */
  longQuestion(key: string): ChoiceField {
    return new ChoiceField(this.page, `apply-input-${key}`);
  }

  /** What the form says is wrong with one question. */
  fieldError(key: string): Locator {
    return this.page.getByTestId(`apply-error-${key}`);
  }

  get submitButton(): Locator {
    return this.page.getByTestId('apply-submit-button');
  }

  /** Save the form; it closes on the answers once the server has taken them. */
  async submit() {
    await this.submitButton.click();
  }

  get cancelButton(): Locator {
    return this.page.getByTestId('apply-cancel-button');
  }

  /** A save the server refused, in its own words. */
  get formError(): Locator {
    return this.page.getByTestId('apply-error');
  }

  /** Reload, beside the refusal of a save from a form that changed since the page read it. */
  get reloadButton(): Locator {
    return this.page.getByTestId('apply-reload-button');
  }

  get essentialFields(): Locator {
    return this.page.getByTestId('apply-essential-fields');
  }

  get essentialEmail(): Locator {
    return this.page.getByTestId('apply-essential-email');
  }

  /** Identity, asked of every applicant whatever the market plan offers (E13/F01/S01). */
  get fullNameInput(): Locator {
    return this.page.getByTestId('apply-essential-full-name-input');
  }

  /**
   * What the vendor is actually called, when that differs from their legal name (E19/F02/S01).
   *
   * Optional: left blank, `display_name` falls back to the full name, so nobody is nameless.
   */
  get preferredNameInput(): Locator {
    return this.page.getByTestId('apply-essential-preferred-name-input');
  }

  /**
   * The name the vendor trades under, asked of every form right after the preferred name (T502).
   *
   * Optional: left blank, the application stores no business name at all.
   */
  get businessNameInput(): Locator {
    return this.page.getByTestId('apply-essential-business-name-input');
  }

  /**
   * The row for one offered market date.
   *
   * Availability is no longer its own question (E19/F01/S02): an organizer's own form has always
   * asked it as one grid - tiers per day, or "not available" - so availability is derived from the
   * tier answer rather than asked beside it.
   */
  dateRow(date: string): Locator {
    return this.page.getByTestId(`apply-essential-tier-day-${date}`);
  }

  /** Say that this is a day the applicant cannot attend. */
  notAvailableCheckbox(date: string): Locator {
    return this.page.getByTestId(`apply-essential-unavailable-${date}`);
  }

  /**
   * The words naming that day: the date as the applicant reads it. Asserted whole, so a second
   * year appended to it is a failure - which a `toContainText` on a substring is not
   * (E14/F01/S01).
   */
  dateLabel(date: string): Locator {
    return this.dateRow(date).getByTestId('apply-essential-tier-day-label');
  }

  /**
   * Tier is a hard filter AND it sets the price, so it is answered per date (E01/F05): a checkbox
   * per (date, tier), in a row for each date the applicant ticked above.
   */
  tierCheckbox(date: string, tier: string): Locator {
    return this.page.getByTestId(`apply-essential-tier-${date}-${tier}`);
  }

  /** Table choice is a radio over the three fixed ways a table can be occupied. */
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
