import { expect, type Locator, type Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';
import { ChoiceField } from './ChoiceField';
import { ReviewerChooser } from './ReviewerChooser';

class ImportList {
  readonly root: Locator;
  readonly find: Locator;
  readonly count: Locator;
  readonly more: Locator;

  constructor(page: Page, testid: string) {
    this.root = page.getByTestId(testid);
    this.find = page.getByTestId(`${testid}-find`);
    this.count = page.getByTestId(`${testid}-count`);
    this.more = page.getByTestId(`${testid}-more`);
  }

  async showAll(): Promise<void> {
    if (await this.more.filter({ hasText: /^Show all/ }).isVisible()) await this.more.click();
  }
}

export class CsvImportPage {
  readonly page: Page;

  readonly view: Locator;
  readonly heading: Locator;
  readonly upload: Locator;
  readonly map: Locator;
  readonly preview: Locator;
  readonly wrongPhase: Locator;
  readonly waitsOnHeading: Locator;
  readonly waitsOn: Locator;
  readonly waitsOnLinks: Locator;

  readonly fileInput: Locator;
  readonly filename: Locator;

  readonly error: Locator;

  readonly columnCount: Locator;
  readonly columnRows: Locator;
  readonly unmappedWarning: Locator;
  readonly allMapped: Locator;

  readonly groupRows: Locator;
  readonly groupShape: Locator;
  readonly groupMembers: Locator;

  readonly restoredBanner: Locator;
  readonly restoredNew: Locator;
  readonly restoredBadges: Locator;

  readonly valueFixes: Locator;
  readonly unmatchedValues: Locator;
  readonly unresolvedWarning: Locator;
  readonly decidedValues: Locator;
  readonly decidedBoxes: Locator;
  readonly backButton: Locator;

  readonly previewButton: Locator;
  readonly previewCounts: Locator;
  readonly sampleRows: Locator;
  readonly rejectedRows: Locator;
  readonly rejectedCount: Locator;
  readonly rejectedWhy: Locator;
  readonly targetMarket: Locator;
  readonly dropZone: Locator;
  readonly previewMerge: Locator;
  readonly previewFailureRows: Locator;
  readonly previewFailures: ImportList;
  readonly rejected: ImportList;
  readonly repeats: ImportList;
  readonly absentNote: Locator;
  readonly returningNote: Locator;
  readonly repeatNote: Locator;

  readonly reviewers: Locator;
  readonly reviewersError: Locator;

  readonly confirmButton: Locator;
  readonly resultSummary: Locator;
  readonly failureRows: Locator;
  readonly failures: ImportList;

  constructor(page: Page) {
    this.page = page;

    this.view = page.getByTestId('import-view');
    this.heading = page.getByTestId('import-heading');
    this.upload = page.getByTestId('import-upload');
    this.map = page.getByTestId('import-map');
    this.preview = page.getByTestId('import-preview');
    this.wrongPhase = page.getByTestId('import-wrong-phase');
    this.waitsOnHeading = this.wrongPhase.getByTestId('blocker-heading');
    this.waitsOn = this.wrongPhase.getByTestId('blocker-item');
    this.waitsOnLinks = this.wrongPhase.getByTestId('blocker-resolution-link');

    this.fileInput = page.getByTestId('import-file-input');
    this.error = page.getByTestId('import-error');
    this.filename = page.getByTestId('import-filename');

    this.columnCount = page.getByTestId('import-column-count');
    this.columnRows = page.getByTestId('import-column-row');
    this.unmappedWarning = page.getByTestId('import-unmapped-warning');
    this.allMapped = page.getByTestId('import-all-mapped');

    this.groupRows = page.getByTestId('import-group-row');
    this.groupShape = page.getByTestId('import-group-shape');
    this.groupMembers = page.getByTestId('import-group-member');

    this.restoredBanner = page.getByTestId('import-restored-banner');
    this.restoredNew = page.getByTestId('import-restored-new');
    this.restoredBadges = page.getByTestId('import-restored-badge');

    this.valueFixes = page.getByTestId('import-value-fixes');
    this.unmatchedValues = page.getByTestId('import-unmatched-value');
    this.unresolvedWarning = page.getByTestId('import-unresolved-warning');
    this.decidedValues = page.getByTestId('import-decided-unmatched-value');
    this.decidedBoxes = page.getByTestId('import-decided-value-fixes');
    this.backButton = page.getByTestId('import-back-button');

    this.previewButton = page.getByTestId('import-preview-button');
    this.previewCounts = page.getByTestId('import-preview-counts');
    this.sampleRows = page.getByTestId('import-sample-row');
    this.rejectedRows = page.getByTestId('import-rejected-row');
    this.rejectedCount = page.getByTestId('import-rejected-count');
    this.rejectedWhy = page.getByTestId('import-rejected-why');
    this.targetMarket = page.getByTestId('import-target-market');
    this.dropZone = page.getByTestId('import-drop-zone');
    this.previewMerge = page.getByTestId('import-preview-merge');
    this.previewFailureRows = page.getByTestId('import-preview-failure-row');
    this.absentNote = page.getByTestId('import-absent-note');
    this.returningNote = page.getByTestId('import-returning-note');
    this.repeatNote = page.getByTestId('import-repeat-note');

    this.reviewers = page.getByTestId('import-reviewers');
    this.reviewersError = page.getByTestId('import-reviewers-error');

    this.confirmButton = page.getByTestId('import-confirm-button');
    this.resultSummary = page.getByTestId('import-result-summary');
    this.failureRows = page.getByTestId('import-failure-row');

    this.previewFailures = new ImportList(page, 'import-preview-failures-list');
    this.failures = new ImportList(page, 'import-failures-list');
    this.repeats = new ImportList(page, 'import-repeats-list');
    this.rejected = new ImportList(page, 'import-rejected-list');
  }

  async allPreviewFailures(): Promise<string[]> {
    await this.previewFailures.showAll();
    return await this.previewFailureRows.allInnerTexts();
  }

  async open(market: Record<string, unknown>): Promise<void> {
    await this.page.goto(marketScreenPath(String(market.id), 'import'));
    await expect(this.view).toBeVisible();
  }

  async chooseFile(contents: string | Buffer): Promise<void> {
    await this.fileInput.setInputFiles({
      name: 'form-responses.csv',
      mimeType: 'text/csv',
      buffer: typeof contents === 'string' ? Buffer.from(contents, 'utf-8') : contents,
    });
  }

  private async mapColumnAt(index: number, targetKey: string): Promise<void> {
    await this.targetSelectAt(index).pick(targetKey);
  }

  async mapColumns(headers: string[], mapping: Record<string, string>): Promise<void> {
    for (const [header, targetKey] of Object.entries(mapping)) {
      await this.mapColumnAt(this.columnIndex(headers, header), targetKey);
    }
  }

  private columnIndex(headers: string[], header: string): number {
    const index = headers.indexOf(header);
    if (index < 0) throw new Error(`Header "${header}" is not in this file`);
    return index;
  }

  private async mapGroupAt(index: number, targetKey: string): Promise<void> {
    await this.groupSelectAt(index).pick(targetKey);
  }

  async mapGroup(headers: string[], firstMemberHeader: string, targetKey: string): Promise<void> {
    await this.mapGroupAt(this.columnIndex(headers, firstMemberHeader), targetKey);
  }

  private async splitGroupAt(index: number): Promise<void> {
    await this.page.getByTestId(`import-split-group-${index}`).click();
  }

  async splitGroup(headers: string[], firstMemberHeader: string): Promise<void> {
    await this.splitGroupAt(this.columnIndex(headers, firstMemberHeader));
  }

  valueFix(value: string): ChoiceField {
    return new ChoiceField(this.page, `import-fix-${value}`);
  }

  async resolveValue(value: string, to: string): Promise<void> {
    await this.valueFix(value).choose(to);
  }

  async ignoreValue(value: string): Promise<void> {
    await this.valueFix(value).choose('__ignore__', 'Ignore this value');
  }

  decidedFix(value: string): ChoiceField {
    return new ChoiceField(this.page, `import-decided-fix-${value}`);
  }

  decision(value: string): Locator {
    return this.decidedFix(value).root;
  }

  columnRow(header: string): Locator {
    return this.columnRows.filter({ hasText: header });
  }

  fixFields(box: Locator): Locator {
    return box.locator('[data-testid*="-fix-"][data-testid$="-input"]');
  }

  get reviewerChooser(): ReviewerChooser {
    return new ReviewerChooser(this.reviewers);
  }

  async clickPreview(): Promise<void> {
    await this.previewButton.click();
  }

  async clickConfirm(): Promise<void> {
    await this.confirmButton.click();
  }

  async importCsv(
    contents: string,
    headers: string[],
    mapping: Record<string, string>,
  ): Promise<void> {
    await this.chooseFile(contents);
    await this.mapColumns(headers, mapping);
    await expect(this.allMapped).toBeVisible();
    await this.previewAndConfirm();
  }

  async previewAndConfirm(): Promise<void> {
    await this.clickPreview();
    await this.clickConfirm();
    await expect(this.resultSummary).toBeVisible();
  }

  targetSelectAt(index: number): ChoiceField {
    return new ChoiceField(this.page, `import-target-select-${index}`);
  }

  groupSelectAt(index: number): ChoiceField {
    return new ChoiceField(this.page, `import-group-select-${index}`);
  }
}
