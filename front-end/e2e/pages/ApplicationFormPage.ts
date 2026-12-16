import type { Locator, Page } from '@playwright/test';
import { ChoiceField } from './ChoiceField';

/** The form tab's steps, in order (E33/F01/S01). */
export type FormStep = 'essentials' | 'questions' | 'preview' | 'review';

/**
 * Page object for the Application Form tab of the Market Setup view.
 * Wraps the form builder (field cards, key/label/type/options inputs), the
 * live applicant preview, the save row, and the D9 lock banner.
 */
export class ApplicationFormPage {
  readonly page: Page;

  // Tabs
  readonly formTab: Locator;
  readonly setupTab: Locator;

  // Steps (E33/F01/S01)
  readonly steps: Locator;
  readonly nextButton: Locator;
  readonly backButton: Locator;

  // Builder
  readonly builder: Locator;
  readonly builderEmpty: Locator;
  readonly addFieldButton: Locator;
  /** "Add from your file", on a market started from a Google Form's responses (E38/F02/S02). */
  readonly addFromFile: ChoiceField;
  /** The one-click "Discord username" question (E46/F01/S02). */
  readonly addDiscordButton: Locator;
  readonly lockBanner: Locator;
  /**
   * "Loading the application form...", shown while the server's copy is read over the one the
   * market already holds. A sweep waits for it to go, or it measures a page nobody stays on.
   */
  readonly loading: Locator;
  readonly loadError: Locator;

  // Save row
  readonly saveButton: Locator;
  readonly saveSuccess: Locator;
  /** Where a refused save says why, the server's own words. */
  readonly saveError: Locator;
  readonly saveHint: Locator;
  readonly validationError: Locator;

  // Preview
  readonly preview: Locator;
  readonly previewEmpty: Locator;
  readonly previewEssential: Locator;

  // Essential fields panel (always present in the builder; not removable)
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

  /** One of the tab's steps, through its header (E33/F01/S01). */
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

  /**
   * The tab buttons cross-fade their colour and underline over 150ms. Screenshots taken inside
   * that window show the outgoing tab still lit, so wait the transition out before asserting or
   * capturing anything about which tab is selected.
   */
  private async settleTabTransition(): Promise<void> {
    await this.page.waitForTimeout(250);
  }

  /** The nth field card in the builder (0-indexed, top to bottom). */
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

  /** What a question's option inputs hold, top to bottom. */
  optionValues(index: number): Promise<string[]> {
    return this.optionInputs(index).evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    );
  }

  /** The list open under one of a question's option fields. */
  optionList(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-option-list');
  }

  /** The rows of the list open under one of a question's option fields. */
  optionRows(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-option-option');
  }

  /** What the open list offers, top to bottom. */
  optionsOffered(index: number): Promise<string[]> {
    return this.optionRows(index).evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-value') as string),
    );
  }

  /** The button that unfolds a question's options past the first 20, and folds them again. */
  optionsFold(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-options-fold');
  }

  /** The note that a question's options are its file's answers. */
  optionsFromFile(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-options-from-file');
  }

  /** The button that puts a question's file answers back in place of edited options. */
  useFileOptionsButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-field-use-file-options-button');
  }

  removeFieldButton(index: number): Locator {
    return this.fieldCard(index).getByTestId('form-builder-remove-field-button');
  }

  async addField(): Promise<void> {
    await this.addFieldButton.click();
  }

  /** Type a label; the key auto-slugs from it until the organizer edits the key. */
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

  /** Append an option to a select/multi-select field and fill it. */
  async addOption(index: number, value: string): Promise<void> {
    await this.fieldCard(index).getByTestId('form-field-add-option-button').click();
    await this.optionInputs(index).last().fill(value);
  }

  /** Add a question from a column of the file the market was started from, by its label. */
  async addQuestionFromFile(label: string): Promise<void> {
    await this.addFromFile.chooseLabelled(label);
  }

  async save(): Promise<void> {
    await this.saveButton.click();
  }

  /** A field in the applicant preview, addressed by its (slugged) key. */
  previewField(key: string): Locator {
    return this.page.getByTestId(`form-preview-field-${key}`);
  }

  /** A question of more than 12 options in the applicant preview, by its key. */
  previewLongQuestion(key: string): ChoiceField {
    return new ChoiceField(this.page, `form-preview-input-${key}`);
  }

  /** One of the five essential-question cards in the builder panel. */
  essentialItem(name: string): Locator {
    return this.page.getByTestId(`essential-item-${name}`);
  }
}
