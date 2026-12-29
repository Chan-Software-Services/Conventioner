import type { Locator, Page } from '@playwright/test';
import { ChoiceField } from './ChoiceField';

export type FormStep = 'essentials' | 'questions' | 'preview' | 'review';

const PAST_THE_150MS_TAB_CROSS_FADE_MS = 250;

export class ApplicationFormPage {
  readonly page: Page;

  readonly formTab: Locator;
  readonly setupTab: Locator;

  readonly steps: Locator;
  readonly nextButton: Locator;
  readonly backButton: Locator;

  readonly builder: Locator;
  readonly builderEmpty: Locator;
  readonly addFieldButton: Locator;
  readonly addFromFile: ChoiceField;
  readonly addDiscordButton: Locator;
  readonly lockBanner: Locator;
  readonly loading: Locator;
  readonly loadError: Locator;

  readonly saveButton: Locator;
  readonly saveSuccess: Locator;
  readonly saveError: Locator;
  readonly saveHint: Locator;
  readonly validationError: Locator;

  readonly preview: Locator;
  readonly previewEmpty: Locator;
  readonly previewEssential: Locator;

  readonly essentialPanel: Locator;
  readonly essentialBadge: Locator;
  readonly essentialDateChips: Locator;
  readonly essentialSectionChips: Locator;
  readonly essentialTableTypeChips: Locator;
  readonly essentialTierChips: Locator;
  readonly essentialDatesEmpty: Locator;
  readonly essentialSectionsEmpty: Locator;
  readonly essentialTableTypesStubbed: Locator;
  readonly essentialTiersEmpty: Locator;

  constructor(page: Page) {
    this.page = page;

    this.formTab = page.getByTestId('market-bar-tab-form');
    this.setupTab = page.getByTestId('market-bar-tab-setup');

    this.steps = page.getByTestId('form-steps');
    this.nextButton = page.getByTestId('form-step-next');
    this.backButton = page.getByTestId('form-step-back');

    this.builder = page.getByTestId('form-builder');
    this.builderEmpty = page.getByTestId('form-builder-empty');
    this.addFieldButton = page.getByTestId('form-builder-add-field-button');
    this.addFromFile = new ChoiceField(page, 'form-builder-add-from-file');
    this.addDiscordButton = page.getByTestId('form-builder-add-discord-button');
    this.lockBanner = page.getByTestId('form-builder-lock-banner');
    this.loading = page.getByTestId('form-builder-loading');
    this.loadError = page.getByTestId('form-builder-load-error');

    this.saveButton = page.getByTestId('form-builder-save-button');
    this.saveSuccess = page.getByTestId('form-builder-save-success');
    this.saveError = page.getByTestId('form-builder-save-error');
    this.saveHint = page.getByTestId('form-builder-save-hint');
    this.validationError = page.getByTestId('form-builder-validation-error');

    this.preview = page.getByTestId('form-preview');
    this.previewEmpty = page.getByTestId('form-preview-empty');
    this.previewEssential = page.getByTestId('form-preview-essential');

    this.essentialPanel = page.getByTestId('essential-fields-panel');
    this.essentialBadge = page.getByTestId('essential-fields-badge');
    this.essentialDateChips = page.getByTestId('essential-date-chip');
    this.essentialSectionChips = page.getByTestId('essential-section-chip');
    this.essentialTableTypeChips = page.getByTestId('essential-table-type-chip');
    this.essentialTierChips = page.getByTestId('essential-tier-chip');
    this.essentialDatesEmpty = page.getByTestId('essential-dates-empty');
    this.essentialSectionsEmpty = page.getByTestId('essential-sections-empty');
    this.essentialTableTypesStubbed = page.getByTestId('essential-table-types-stubbed');
    this.essentialTiersEmpty = page.getByTestId('essential-tiers-empty');
  }

  async openFormTab(): Promise<void> {
    await this.formTab.click();
    await this.steps.waitFor({ state: 'visible' });
    await this.settleTabTransition();
  }

  async openStep(step: FormStep): Promise<void> {
    await this.step(step).click();
    await this.page.getByTestId(`form-step-body-${step}`).waitFor({ state: 'visible' });
  }

  step(step: FormStep): Locator {
    return this.page.getByTestId(`form-step-${step}`);
  }

  async openSetupTab(): Promise<void> {
    await this.setupTab.click();
    await this.settleTabTransition();
  }

  private async settleTabTransition(): Promise<void> {
    await this.page.waitForTimeout(PAST_THE_150MS_TAB_CROSS_FADE_MS);
  }

  fieldCard(index: number): Locator {
    return this.builder.getByTestId('form-builder-field-item').nth(index);
  }

  labelInput(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-label-input');
  }

  keyInput(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-key-input');
  }

  typeSelect(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-type-select');
  }

  requiredCheckbox(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-required-checkbox');
  }

  helpTextInput(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-help-input');
  }

  optionInputs(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-option-input');
  }

  optionValues(index: number): Promise<string[]> {
    return this.optionInputs(index).evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    );
  }

  optionList(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-option-list');
  }

  optionRows(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-option-option');
  }

  optionsOffered(index: number): Promise<string[]> {
    return this.optionRows(index).evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-value') as string),
    );
  }

  optionsFold(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-options-fold');
  }

  optionsFromFile(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-options-from-file');
  }

  useFileOptionsButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-use-file-options-button');
  }

  moveUpButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-builder-move-up');
  }

  moveDownButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-builder-move-down');
  }

  removeFieldButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-builder-remove-field-button');
  }

  async addField(): Promise<void> {
    await this.addFieldButton.click();
  }

  async fillLabel(index: number, label: string): Promise<void> {
    await this.labelInput(index).fill(label);
  }

  async selectType(index: number, type: string): Promise<void> {
    await this.typeSelect(index).selectOption(type);
  }

  async toggleRequired(index: number): Promise<void> {
    await this.requiredCheckbox(index).click();
  }

  async fillHelpText(index: number, text: string): Promise<void> {
    await this.helpTextInput(index).fill(text);
  }

  async addOption(index: number, value: string): Promise<void> {
    await this.fieldCard(index).getByTestId('form-field-add-option-button').click();
    await this.optionInputs(index).last().fill(value);
  }

  async addQuestionFromFile(label: string): Promise<void> {
    await this.addFromFile.chooseLabelled(label);
  }

  async save(): Promise<void> {
    await this.saveButton.click();
  }

  previewField(key: string): Locator {
    return this.page.getByTestId(`form-preview-field-${key}`);
  }

  previewLongQuestion(key: string): ChoiceField {
    return new ChoiceField(this.page, `form-preview-input-${key}`);
  }

  essentialItem(name: string): Locator {
    return this.page.getByTestId(`essential-item-${name}`);
  }
}
