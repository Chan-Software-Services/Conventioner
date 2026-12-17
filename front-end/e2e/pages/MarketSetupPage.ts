import { type Locator, type Page } from '@playwright/test';
import { marketSetupPath } from '../helpers/marketScreens';
import { ApplicationFormPage } from './ApplicationFormPage';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Page object for the Market Setup wizard view.
 * Covers wizard step navigation (Back/Next/Assign),
 * and interactions with the setup wizard sub-components.
 */
export class MarketSetupPage {
  readonly page: Page;

  // Wizard navigation
  readonly assignButton: Locator;

  // Page 1: Locations
  readonly locationAddButton: Locator;

  // Page 1: Sections
  readonly sectionAddButton: Locator;

  // Page 2: Assignment options
  readonly optionsMaxAssignmentsInput: Locator;
  readonly optionsMaxProportionInput: Locator;

  // Tabs: the view hosts the setup wizard, the form builder and the application monitor
  readonly setupTab: Locator;
  readonly formTab: Locator;
  readonly applicationsTab: Locator;

  // Phase control panel, above the tabs
  readonly phaseControlPanel: Locator;
  readonly currentPhase: Locator;
  readonly phaseBlockers: Locator;

  // How vendors apply: the intake choice, and the start from a Google Form's responses under it
  readonly startFromCsvButton: Locator;
  readonly startFromCsvDisabled: Locator;
  /** What the start drafts and that it imports no one, worded for the intake chosen (T205/F20). */
  readonly startFromCsvHelp: Locator;
  readonly startFromCsvReason: Locator;

  /** What the start from a Google Form drafted, said once on the Questions tab it lands on (T205). */
  readonly draftedFrom: Locator;
  /** The notice's links to where what the first import still waits on is done. */
  readonly draftedFromLinks: Locator;

  readonly assignError: Locator;
  /** Why Assign is unavailable in this market's phase (E10/F03/S02). */
  readonly assignPhaseHint: Locator;

  /** "Plan saved", once the server holds the last edit (T271). */
  readonly planSaved: Locator;
  /** A plan save the server refused, in its words (T271, ADR 0024). */
  readonly planRefused: Locator;

  constructor(page: Page) {
    this.page = page;

    this.assignButton = page.getByTestId('market-setup-assign-button');

    this.locationAddButton = page.getByTestId('setup-location-add-button');

    this.sectionAddButton = page.getByTestId('setup-section-add-button');
    this.optionsMaxAssignmentsInput = page.getByTestId('setup-options-max-assignments-input');
    this.optionsMaxProportionInput = page.getByTestId('setup-options-max-proportion-input');

    this.setupTab = page.getByTestId('market-bar-tab-setup');
    this.formTab = page.getByTestId('market-bar-tab-form');
    this.applicationsTab = page.getByTestId('market-bar-tab-applications');

    this.phaseControlPanel = page.getByTestId('phase-rail');
    this.currentPhase = page.getByTestId('phase-rail-current');
    this.phaseBlockers = page.getByTestId('phase-rail-blockers');

    this.startFromCsvButton = page.getByTestId('plan-start-from-csv-link');
    this.startFromCsvDisabled = page.getByTestId('plan-start-from-csv-disabled');
    this.startFromCsvHelp = page.getByTestId('plan-start-from-csv-help');
    this.startFromCsvReason = page.getByTestId('plan-start-from-csv-reason');

    this.draftedFrom = page.getByTestId('drafted-from');
    this.draftedFromLinks = page.getByTestId('drafted-from-link');

    this.assignError = page.getByTestId('market-setup-assign-error');
    this.assignPhaseHint = page.getByTestId('market-setup-assign-phase-hint');

    this.planSaved = page.getByTestId('market-setup-plan-saved');
    this.planRefused = page.getByTestId('market-setup-plan-refused');
  }

  // --- Tabs ---

  /** Choose how vendors reach this market on the How vendors apply card. */
  async chooseIntake(mode: 'csv' | 'form'): Promise<void> {
    await this.page.getByTestId(`setup-intake-mode-${mode}`).click();
  }

  async openSetupTab(): Promise<void> {
    await this.setupTab.click();
  }

  async openApplicationsTab(): Promise<void> {
    await this.applicationsTab.click();
  }

  // --- Phase control ---

  /**
   * Fire a transition from the rail.
   *
   * Only the one step onward sits on the rail itself; back and destructive edges are behind the
   * overflow menu (E10/F01/S01), so this opens it when the step it wants is not on show.
   */
  async clickTransition(toPhase: string): Promise<void> {
    const action = this.page.getByTestId(`phase-transition-${toPhase}`);
    if (!(await action.isVisible().catch(() => false))) {
      await this.page.getByTestId('phase-rail-menu-button').click();
    }
    await action.click();
  }

  /**
   * Move the market to a phase, and wait for the panel to say it got there.
   *
   * `expectedLabel` is the phase as the organizer reads it, not the stored value: asserting on it
   * is what turns a refused transition into a failure that names the phase rather than a timeout
   * somewhere later.
   */
  async advancePhaseTo(toPhase: string, expectedLabel: string): Promise<void> {
    await this.clickTransition(toPhase);
    const arrived = this.page.getByTestId('phase-rail-current').filter({ hasText: expectedLabel });

    // Opening applications on a market whose vendors apply on its page offers the reviewers first,
    // to someone who may choose them (E38/F07/S02); this opens as before, with no one chosen.
    if (toPhase === 'applications') {
      const opening = this.page.getByTestId('open-applications-submit-button');
      await opening.or(arrived).first().waitFor({ timeout: 10000 });
      if (await opening.isVisible()) await opening.click();
    }

    // Publishing confirms, because it is one of the two edges with no route back: it opens the
    // market's days, and check-in on its vendor page.
    const publishConfirm = this.page.getByTestId('sweep-confirm-submit-button');
    if (await publishConfirm.isVisible({ timeout: 2000 }).catch(() => false)) {
      await publishConfirm.click();
    }

    await this.page.getByTestId('phase-rail-current').waitFor({ state: 'visible' });
    await arrived.waitFor({ timeout: 10000 });
  }

  /**
   * Decide Review setup as an organizer does (T206): follow the rail's fix to Review setup and choose
   * "Nothing leads the card" and "No automatic rejections", one click each. Review waits on both, so
   * a walk that takes a draft into Review through the screens takes it here, and the rail then
   * offers what comes next.
   */
  async decideOnReviewSetup(): Promise<void> {
    await this.page
      .getByTestId('phase-rail-fix')
      .filter({ hasText: 'Decide what reviewers read first' })
      .click();
    await this.decideNothingOnReviewSetup();
  }

  /**
   * Decide Review setup for a form of essential questions alone (T260). While the form has none of
   * the organizer's own questions the rail offers the form first, named `formFirst` ("Add your
   * questions", or "Draft from your Google Form"); an organizer who asks nothing of their own
   * passes it by, opening Review setup as the form tab's last step, and decides there.
   */
  async decideOnReviewSetupAskingNothingOfTheirOwn(formFirst: string): Promise<void> {
    await this.page.getByTestId('phase-rail-fix').filter({ hasText: formFirst }).waitFor();
    const form = new ApplicationFormPage(this.page);
    await form.openFormTab();
    await form.openStep('review');
    await this.decideNothingOnReviewSetup();
  }

  /** On Review setup: "Nothing leads the card" and "No automatic rejections", one click each. */
  private async decideNothingOnReviewSetup(): Promise<void> {
    // Its write landed before anything goes on: a navigation may cancel a request in flight.
    await Promise.all([
      this.page.waitForResponse(
        (response) =>
          response.url().includes('/review-highlights') && response.request().method() === 'PUT',
      ),
      this.page.getByTestId('review-highlights-none').click(),
    ]);
    await this.page.getByTestId('review-highlights-none-chosen').waitFor();
    // The rail offers no link to the page it is on, so the second decision is taken here.
    await Promise.all([
      this.page.waitForResponse(
        (response) =>
          response.url().includes('/rejection-rules') && response.request().method() === 'PUT',
      ),
      this.page.getByTestId('rejection-rules-none').click(),
    ]);
    await this.page.getByTestId('rejection-rules-none-chosen').waitFor();
  }

  /**
   * The PLAN, named explicitly.
   *
   * A market's bare setup URL opens the surface its phase is worked on (E18/F02/S02), so
   * a page object whose other helpers all edit the plan has to say which surface it wants.
   */
  async goto(marketId: string): Promise<void> {
    await this.page.goto(marketSetupPath(marketId, 'setup'));
  }

  /**
   * Publish results on the Applications page, where the rail leads in Assignment, and confirm.
   * Every market publishes them before it goes live, on either path (ADR 0022).
   */
  async publishResults(marketId: string): Promise<void> {
    await this.openPublishResults(marketId);
    await this.confirmPublishResults();
  }

  /** Open Publish results' confirmation on the Applications page; its window, to read. */
  async openPublishResults(marketId: string): Promise<Locator> {
    await this.page.goto(marketSetupPath(marketId, 'applications'));
    await this.page.getByTestId('applications-publish-button').click();
    const confirm = this.page.getByTestId('publish-results-window');
    await confirm.waitFor();
    return confirm;
  }

  /** Confirm the open Publish results, and wait for the market to say its results are out. */
  async confirmPublishResults(): Promise<void> {
    await this.page.getByTestId('publish-results-submit-button').click();
    await this.page.getByTestId('applications-published-badge').waitFor({ timeout: 10000 });
  }

  /**
   * Assign lives on the ASSIGNMENT surface now (E18/F02/S04), not on the plan - it is refused
   * outside the assignment phase, so a permanently disabled button beside the dates explained a
   * rule instead of applying it.
   */
  async gotoAssignment(): Promise<void> {
    // Click the tab rather than navigating: a hard `goto` reloads the app and drops whatever the
    // debounced plan save has not written yet, which an organizer switching tabs never does.
    await this.page.getByTestId('market-bar-tab-assignment').click();
    await this.assignButton.waitFor({ state: 'visible', timeout: 15000 });
  }

  async clickAssign(): Promise<void> {
    if (!(await this.assignButton.isVisible())) await this.gotoAssignment();
    await this.assignButton.click();
  }

  async isAssignEnabled(): Promise<boolean> {
    if (!(await this.assignButton.isVisible())) await this.gotoAssignment();
    return await this.assignButton.isEnabled();
  }

  // --- Page 0: Market dates ---

  /**
   * Choose a market day on the calendar.
   *
   * A market date is a date. It used to also need a spreadsheet column chosen beside it, and then
   * a row with an invisible native date input laid across it - the calendar replaced both
   * (E18/F01/S02), so this walks to the month and clicks the day.
   */
  async addMarketDate(date: string): Promise<void> {
    const [year, month] = date.split('-').map(Number);
    const wanted = `${MONTH_NAMES[month - 1]} ${year}`;
    const shown = this.page.getByTestId('setup-dates-month');
    await shown.waitFor({ state: 'visible', timeout: 15000 });

    // Step rather than jump: the control has no month picker, which is what an organizer has too.
    for (let guard = 0; guard < 60; guard += 1) {
      const now = (await shown.innerText()).trim();
      if (now === wanted) break;
      const [shownMonth, shownYear] = now.split(' ');
      const forward =
        Number(shownYear) < year ||
        (Number(shownYear) === year && MONTH_NAMES.indexOf(shownMonth) < month - 1);
      await this.page
        .getByTestId(forward ? 'setup-dates-next-month' : 'setup-dates-prev-month')
        .click();
    }

    await this.dateDay(date).click();
  }

  /** A day of the dates calendar, pressed when it is a market date (`aria-pressed`). */
  dateDay(date: string): Locator {
    return this.page.getByTestId(`setup-dates-day-${date}`);
  }

  /** Get a date column select by row index. */
  getDateColumnSelect(index: number): Locator {
    return this.page.getByTestId(`setup-dates-column-select-${index}`);
  }

  // --- Page 1: Path choice ---

  // --- Page 1: Locations ---

  /** Add a new location with the given name. */
  /**
   * Name a tier.
   *
   * Tiers used to arrive pre-filled, scraped from the uploaded spreadsheet's cell values. There
   * is no spreadsheet behind a market any more and a tier is the organizer's own decision, so
   * every test that needs one names it.
   */
  async addTier(name: string, index: number = 0): Promise<void> {
    await this.page.getByTestId('setup-tier-add-button').click();
    const nameInput = this.page.getByTestId(`setup-tier-name-input-${index}`);
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.fill(name);
  }

  async addLocation(name: string, index: number = 0): Promise<void> {
    await this.locationAddButton.click();
    const nameInput = this.page.getByTestId(`setup-location-name-input-${index}`);
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.fill(name);
  }

  /** Get a location name input by row index. */
  getLocationNameInput(index: number): Locator {
    return this.page.getByTestId(`setup-location-name-input-${index}`);
  }

  // --- Page 1: Sections ---

  /** Add a new section row and configure it. */
  async addSection(
    name: string,
    locationOptionLabel: string,
    tierOptionLabel: string,
    count: number,
    index: number = 0,
  ): Promise<void> {
    await this.sectionAddButton.click();
    const nameInput = this.page.getByTestId(`setup-section-name-input-${index}`);
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.fill(name);
    await this.page
      .getByTestId(`setup-section-location-select-${index}`)
      .selectOption({ label: locationOptionLabel });
    // Resolve the tier option matching the requested label, then select by index.
    // Index-based selection preserves the bound TierObject reference (with its id field);
    // index 0 is the disabled placeholder ("Select a tier"), so real options start at 1.
    const tierSelect = this.page.getByTestId(`setup-section-tier-select-${index}`);
    const tierOptionIndex = await tierSelect
      .locator('option')
      .evaluateAll(
        (options, label) =>
          options.findIndex((option) => (option.textContent ?? '').trim() === label),
        tierOptionLabel,
      );
    if (tierOptionIndex < 1) {
      throw new Error(`Tier option "${tierOptionLabel}" not found in section tier select`);
    }
    await tierSelect.selectOption({ index: tierOptionIndex });
    await this.page.getByTestId(`setup-section-count-input-${index}`).fill(String(count));
  }

  /** Get a section name input by row index. */
  getSectionNameInput(index: number): Locator {
    return this.page.getByTestId(`setup-section-name-input-${index}`);
  }

  /** Get a section location select by row index. */
  getSectionLocationSelect(index: number): Locator {
    return this.page.getByTestId(`setup-section-location-select-${index}`);
  }

  /** Get a section tier select by row index. */
  getSectionTierSelect(index: number): Locator {
    return this.page.getByTestId(`setup-section-tier-select-${index}`);
  }

  /** Get a section count input by row index. */
  getSectionCountInput(index: number): Locator {
    return this.page.getByTestId(`setup-section-count-input-${index}`);
  }

  // --- Page 2: Assignment options ---

  /**
   * Set the max assignments per vendor.
   *
   * Assignment options moved to the assignment surface with Assign (E18/F02/S04), so this goes
   * there if it is not already looking at it - a priority rule names a form field, and neither
   * card can be filled in meaningfully while a market is still being planned.
   */
  async setMaxAssignmentsPerVendor(value: number): Promise<void> {
    if (!(await this.optionsMaxAssignmentsInput.isVisible())) await this.gotoAssignment();
    await this.optionsMaxAssignmentsInput.fill(String(value));
  }

  /** Set the max half table proportion per section. */
  async setMaxHalfTableProportion(value: number): Promise<void> {
    await this.optionsMaxProportionInput.fill(String(value));
  }

  // --- Plan editor helpers ---

  /**
   * Wait for the plan editor to be on screen.
   *
   * It used to wait for the wizard's Next button; the plan is one page now (E10/F02/S01). It then
   * waited for Assign, which left the plan for the assignment surface (E18/F02/S04). What it waits
   * for now is the first thing the plan asks for: the calendar of market days (E18/F01/S02).
   */
  async waitForWizard(): Promise<void> {
    await this.page.getByTestId('setup-dates-month').waitFor({ state: 'visible', timeout: 10000 });
  }

  /** Wait for the Assign button to become enabled (all required options configured). */
  async waitForAssignEnabled(): Promise<void> {
    if (!(await this.assignButton.isVisible())) await this.gotoAssignment();
    await this.assignButton.waitFor({ state: 'visible', timeout: 5000 });
    // The button should not be disabled
    await this.page.waitForFunction(
      () => {
        const btn = document.querySelector(
          '[data-testid="market-setup-assign-button"]',
        ) as HTMLButtonElement;
        return btn && !btn.disabled;
      },
      { timeout: 10000 },
    );
  }
}
