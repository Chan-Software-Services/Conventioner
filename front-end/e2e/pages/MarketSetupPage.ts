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

export class MarketSetupPage {
  readonly page: Page;

  readonly assignButton: Locator;

  readonly locationAddButton: Locator;

  readonly sectionAddButton: Locator;

  readonly optionsMaxAssignmentsInput: Locator;
  readonly optionsMaxProportionInput: Locator;

  readonly setupTab: Locator;
  readonly formTab: Locator;
  readonly applicationsTab: Locator;
  readonly marketBar: Locator;
  readonly currentTabDot: Locator;

  readonly phaseControlPanel: Locator;
  readonly currentPhase: Locator;
  readonly phaseBlockers: Locator;

  readonly startFromCsvButton: Locator;
  readonly startFromCsvDisabled: Locator;
  readonly startFromCsvHelp: Locator;
  readonly startFromCsvReason: Locator;

  readonly draftedFrom: Locator;
  readonly draftedFromLinks: Locator;

  readonly assignError: Locator;
  readonly assignPhaseHint: Locator;

  readonly planSaved: Locator;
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
    this.marketBar = page.getByTestId('market-bar');
    this.currentTabDot = page.getByTestId('market-bar-current-dot');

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

  async chooseIntake(mode: 'csv' | 'form'): Promise<void> {
    await this.page.getByTestId(`setup-intake-mode-${mode}`).click();
  }

  marketTab(name: string): Locator {
    return this.page.getByTestId(`market-bar-tab-${name}`);
  }

  async openSetupTab(): Promise<void> {
    await this.setupTab.click();
  }

  async openApplicationsTab(): Promise<void> {
    await this.applicationsTab.click();
  }

  async clickTransition(toPhase: string): Promise<void> {
    const action = this.page.getByTestId(`phase-transition-${toPhase}`);
    if (!(await action.isVisible().catch(() => false))) {
      await this.page.getByTestId('phase-rail-menu-button').click();
    }
    await action.click();
  }

  async advancePhaseTo(toPhase: string, expectedLabel: string): Promise<void> {
    await this.clickTransition(toPhase);
    const arrived = this.page.getByTestId('phase-rail-current').filter({ hasText: expectedLabel });

    if (toPhase === 'applications') {
      const opening = this.page.getByTestId('open-applications-submit-button');
      await opening.or(arrived).first().waitFor({ timeout: 10000 });
      if (await opening.isVisible()) await opening.click();
    }

    const publishConfirm = this.page.getByTestId('sweep-confirm-submit-button');
    if (await publishConfirm.isVisible({ timeout: 2000 }).catch(() => false)) {
      await publishConfirm.click();
    }

    await this.page.getByTestId('phase-rail-current').waitFor({ state: 'visible' });
    await arrived.waitFor({ timeout: 10000 });
  }

  async decideOnReviewSetup(): Promise<void> {
    await this.page
      .getByTestId('phase-rail-fix')
      .filter({ hasText: 'Decide what reviewers read first' })
      .click();
    await this.decideNothingOnReviewSetup();
  }

  async decideOnReviewSetupAskingNothingOfTheirOwn(formFirst: string): Promise<void> {
    await this.page.getByTestId('phase-rail-fix').filter({ hasText: formFirst }).waitFor();
    const form = new ApplicationFormPage(this.page);
    await form.openFormTab();
    await form.openStep('review');
    await this.decideNothingOnReviewSetup();
  }

  private async decideNothingOnReviewSetup(): Promise<void> {
    await Promise.all([
      this.page.waitForResponse(
        (response) =>
          response.url().includes('/review-highlights') && response.request().method() === 'PUT',
      ),
      this.page.getByTestId('review-highlights-none').click(),
    ]);
    await this.page.getByTestId('review-highlights-none-chosen').waitFor();
    await Promise.all([
      this.page.waitForResponse(
        (response) =>
          response.url().includes('/rejection-rules') && response.request().method() === 'PUT',
      ),
      this.page.getByTestId('rejection-rules-none').click(),
    ]);
    await this.page.getByTestId('rejection-rules-none-chosen').waitFor();
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(marketSetupPath(marketId, 'setup'));
  }

  async publishResults(marketId: string): Promise<void> {
    await this.openPublishResults(marketId);
    await this.confirmPublishResults();
  }

  async openPublishResults(marketId: string): Promise<Locator> {
    await this.page.goto(marketSetupPath(marketId, 'applications'));
    await this.page.getByTestId('applications-publish-button').click();
    const confirm = this.page.getByTestId('publish-results-window');
    await confirm.waitFor();
    return confirm;
  }

  async confirmPublishResults(): Promise<void> {
    await this.page.getByTestId('publish-results-submit-button').click();
    await this.page.getByTestId('applications-published-badge').waitFor({ timeout: 10000 });
  }

  async gotoAssignment(): Promise<void> {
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

  async addMarketDate(date: string): Promise<void> {
    const [year, month] = date.split('-').map(Number);
    const wanted = `${MONTH_NAMES[month - 1]} ${year}`;
    const shown = this.page.getByTestId('setup-dates-month');
    await shown.waitFor({ state: 'visible', timeout: 15000 });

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

  dateDay(date: string): Locator {
    return this.page.getByTestId(`setup-dates-day-${date}`);
  }

  getDateColumnSelect(index: number): Locator {
    return this.page.getByTestId(`setup-dates-column-select-${index}`);
  }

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

  getLocationNameInput(index: number): Locator {
    return this.page.getByTestId(`setup-location-name-input-${index}`);
  }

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

  getSectionNameInput(index: number): Locator {
    return this.page.getByTestId(`setup-section-name-input-${index}`);
  }

  getSectionLocationSelect(index: number): Locator {
    return this.page.getByTestId(`setup-section-location-select-${index}`);
  }

  getSectionTierSelect(index: number): Locator {
    return this.page.getByTestId(`setup-section-tier-select-${index}`);
  }

  getSectionCountInput(index: number): Locator {
    return this.page.getByTestId(`setup-section-count-input-${index}`);
  }

  async setMaxAssignmentsPerVendor(value: number): Promise<void> {
    if (!(await this.optionsMaxAssignmentsInput.isVisible())) await this.gotoAssignment();
    await this.optionsMaxAssignmentsInput.fill(String(value));
  }

  async setMaxHalfTableProportion(value: number): Promise<void> {
    await this.optionsMaxProportionInput.fill(String(value));
  }

  async waitForWizard(): Promise<void> {
    await this.page.getByTestId('setup-dates-month').waitFor({ state: 'visible', timeout: 10000 });
  }

  async waitForAssignEnabled(): Promise<void> {
    if (!(await this.assignButton.isVisible())) await this.gotoAssignment();
    await this.assignButton.waitFor({ state: 'visible', timeout: 5000 });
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
