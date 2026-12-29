import { marketScreenPath } from '../helpers/marketScreens';
import { expect, type Locator, type Page } from '@playwright/test';

type Picker = 'vendor' | 'swap-target' | 'move-target';

type SeatAction = 'move' | 'swap';

const ACTION_OF: Partial<Record<Picker, SeatAction>> = {
  'swap-target': 'swap',
  'move-target': 'move',
};

export class TablesPage {
  readonly page: Page;

  readonly dateFilterChip: Locator;
  readonly sectionFilterChip: Locator;
  readonly choiceFilterChip: Locator;
  readonly clearAllFilterButton: Locator;
  readonly tableRows: Locator;
  readonly countAssigned: Locator;
  readonly countPartial: Locator;
  readonly countEmpty: Locator;
  readonly dialog: Locator;
  readonly dialogWarning: Locator;
  readonly dialogError: Locator;
  readonly searchInput: Locator;
  readonly searchChip: Locator;
  readonly historyButton: Locator;
  readonly historyDialog: Locator;
  readonly historyEntries: Locator;
  readonly showAll: Locator;
  readonly historySentences: Locator;
  readonly historyVendorLinks: Locator;
  readonly historyMarketDay: Locator;
  readonly historyDays: Locator;
  readonly historyClear: Locator;

  constructor(page: Page) {
    this.page = page;

    this.countAssigned = page.getByTestId('tables-count-assigned');
    this.countPartial = page.getByTestId('tables-count-partial');
    this.countEmpty = page.getByTestId('tables-count-empty');
    this.dateFilterChip = page.getByTestId('tables-filter-chip-date');
    this.sectionFilterChip = page.getByTestId('tables-filter-chip-section');
    this.choiceFilterChip = page.getByTestId('tables-filter-chip-choice');
    this.clearAllFilterButton = page.getByTestId('tables-filter-chip-clear-all');
    this.tableRows = page.getByTestId('tables-table-row');
    this.dialog = page.getByTestId('placement-dialog-window');
    this.dialogWarning = page.getByTestId('placement-dialog-warning');
    this.dialogError = page.getByTestId('placement-dialog-error');
    this.searchInput = page.getByTestId('tables-filter-search');
    this.searchChip = page.getByTestId('tables-filter-chip-search');
    this.historyButton = page.getByTestId('result-history-button');
    this.showAll = page.getByTestId('tables-show-all');
    this.historyDialog = page.getByTestId('assignment-history-dialog-window');
    this.historyEntries = this.historyDialog.getByTestId('market-history-entry');
    this.historySentences = this.historyDialog.getByTestId('market-history-sentence');
    this.historyVendorLinks = this.historyDialog.getByTestId('market-history-vendor-link');
    this.historyMarketDay = this.historyDialog.getByTestId('market-history-market-day');
    this.historyDays = this.historyDialog.getByTestId('market-history-day');
    this.historyClear = this.historyDialog.getByTestId('market-history-clear');
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(marketScreenPath(marketId, 'assignments'));
  }

  async gotoWithFilters(marketId: string, query: Record<string, string>): Promise<void> {
    const params = new URLSearchParams(query).toString();
    await this.page.goto(`${marketScreenPath(marketId, 'assignments')}?${params}`);
  }

  async clearAllFilters(): Promise<void> {
    await this.clearAllFilterButton.click();
  }

  section(date: string, name: string): { heading: Locator; rows: Locator; fold: Locator } {
    const testid = `tables-section-${date}-${name}`;
    return {
      heading: this.page.getByTestId(`${testid}-heading`),
      rows: this.page.getByTestId(`${testid}-row`),
      fold: this.page.getByTestId(`${testid}-fold`),
    };
  }

  async unfoldTo(tableCode: string): Promise<Locator> {
    const row = this.row(tableCode);
    if (!(await row.count())) {
      await this.showAll.click();
      await expect(this.showAll).toHaveText('Show fewer');
    }
    return row;
  }

  row(tableCode: string): Locator {
    return this.page.locator(`[data-testid="tables-table-row"][data-table-code="${tableCode}"]`);
  }

  vacantSeat(tableCode: string, nth = 0): Locator {
    return this.row(tableCode).getByTestId('tables-seat-empty').nth(nth);
  }

  seatIn(tableCode: string, email: string): Locator {
    return this.row(tableCode).locator(`[data-vendor-email="${email}"]`);
  }

  occupiedSeat(tableCode: string, nth = 0): Locator {
    return this.row(tableCode).getByTestId('tables-seat-occupied').nth(nth);
  }

  async search(words: string): Promise<void> {
    await this.searchInput.fill(words);
  }

  async shownTableCodes(): Promise<string[]> {
    const codes: string[] = [];
    for (const row of await this.tableRows.all()) {
      codes.push((await row.getAttribute('data-table-code')) ?? '');
    }
    return codes;
  }

  async openHistory(): Promise<void> {
    await this.historyButton.click();
    await this.historyDialog.waitFor();
  }

  async scrollHistoryToEnd(): Promise<void> {
    await this.page
      .getByTestId('assignment-history-dialog-body')
      .evaluate((body) => body.scrollTo({ top: body.scrollHeight }));
  }

  async openVendor(seat: Locator): Promise<void> {
    await seat.getByTestId('tables-seat-vendor').click();
  }

  async change(seat: Locator): Promise<void> {
    await seat.getByTestId('tables-seat-change').click();
  }

  async occupantOf(seat: Locator): Promise<string> {
    return (await seat.getAttribute('data-vendor-email')) ?? '';
  }

  async tableCodeOf(seat: Locator): Promise<string> {
    return (
      (await seat
        .locator('xpath=ancestor::*[@data-testid="tables-table-row"]')
        .getAttribute('data-table-code')) ?? ''
    );
  }

  async setFilter(name: 'date' | 'section' | 'tier' | 'choice', value: string): Promise<void> {
    await this.page.getByTestId(`tables-filter-${name}`).selectOption(value);
  }

  async chooseAction(which: SeatAction): Promise<void> {
    await this.action(which).check();
  }

  action(which: SeatAction): Locator {
    return this.dialog.getByTestId(`placement-dialog-action-${which}`);
  }

  get moveButton(): Locator {
    return this.dialog.getByTestId('placement-dialog-move');
  }

  private async chooseActionFor(which: Picker): Promise<void> {
    const action = ACTION_OF[which];
    if (action) await this.chooseAction(action);
  }

  picker(which: Picker): Locator {
    return this.dialog.getByTestId(`placement-dialog-${which}`);
  }

  pickerField(which: Picker): Locator {
    return this.dialog.getByTestId(`placement-dialog-${which}-input`);
  }

  pickerList(which: Picker): Locator {
    return this.dialog.getByTestId(`placement-dialog-${which}-list`);
  }

  pickerOptions(which: Picker, group?: string): Locator {
    const within = group ? this.dialog.getByTestId(group) : this.pickerList(which);
    return within.getByTestId(`placement-dialog-${which}-option`);
  }

  moveOption(tableCode: string): Locator {
    return this.pickerOptions('move-target').and(this.page.locator(`[data-value="${tableCode}"]`));
  }

  async moveOptionCodes(): Promise<string[]> {
    return this.pickerOptions('move-target').evaluateAll((options) =>
      options.map((option) => option.getAttribute('data-value') ?? ''),
    );
  }

  pickerOption(which: Picker, email: string): Locator {
    return this.pickerOptions(which).filter({ hasText: `(${email})` });
  }

  async openPicker(which: Picker): Promise<void> {
    await this.chooseActionFor(which);
    await this.pickerField(which).click();
    await this.pickerList(which).waitFor();
  }

  async pick(which: Picker, email: string, words = email): Promise<void> {
    await this.chooseActionFor(which);
    await this.pickerField(which).fill(words);
    await this.pickerOption(which, email).click();
  }

  get seatedElsewhere(): Locator {
    return this.dialog.getByTestId('placement-dialog-seated-elsewhere');
  }

  get placeButton(): Locator {
    return this.dialog.getByTestId('placement-dialog-confirm');
  }

  seatOf(email: string): Locator {
    return this.page.locator(`[data-testid="tables-seat-occupied"][data-vendor-email="${email}"]`);
  }

  async placeVendor(email: string): Promise<void> {
    await this.pick('vendor', email);
    await this.placeButton.click();
  }

  async swapWith(email: string): Promise<void> {
    await this.pick('swap-target', email);
    await this.dialog.getByTestId('placement-dialog-swap').click();
  }

  async moveTo(tableCode: string): Promise<void> {
    await this.chooseAction('move');
    await this.pickerField('move-target').fill(tableCode);
    await this.moveOption(tableCode).click();
    await this.moveButton.click();
  }

  async cancel(): Promise<void> {
    await this.dialog.getByTestId('placement-dialog-cancel').click();
  }

  async freeSeat(): Promise<void> {
    await this.dialog.getByTestId('placement-dialog-free').click();
  }
}
