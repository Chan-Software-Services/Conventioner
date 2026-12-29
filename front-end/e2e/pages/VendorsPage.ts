import type { Locator, Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';

export class VendorsPage {
  readonly page: Page;

  readonly searchInput: Locator;
  readonly vendorListItems: Locator;
  readonly listRows: Locator;
  readonly listCount: Locator;
  readonly showMore: Locator;
  readonly detailCloseButton: Locator;
  readonly detailPanel: Locator;
  readonly detailOverlay: Locator;
  readonly detailAssignmentItems: Locator;
  readonly detailHistorySentences: Locator;
  readonly detailContent: Locator;
  readonly dateFilter: Locator;
  readonly choiceFilter: Locator;
  readonly dateFilterChip: Locator;
  readonly clearAllFilterButton: Locator;
  readonly summary: Locator;
  readonly unassignedOnly: Locator;
  readonly exportButton: Locator;
  readonly discordStates: Locator;
  readonly discordRow: Locator;
  readonly discordFilter: Locator;
  readonly discordChecked: Locator;
  readonly checkDiscordButton: Locator;
  readonly discordError: Locator;
  readonly giveRolesButton: Locator;
  readonly roleReport: Locator;
  readonly roleReportOpen: Locator;
  readonly roleReportWho: Locator;
  readonly detailGiver: Locator;

  constructor(page: Page) {
    this.page = page;

    this.searchInput = page.getByTestId('vendors-search-input');
    this.vendorListItems = page.getByTestId('vendors-list-item');
    this.listRows = page.getByTestId('vendors-list').locator('[data-list-row]');
    this.listCount = page.getByTestId('vendors-list-count');
    this.showMore = page.getByTestId('vendors-list-more');
    this.detailCloseButton = page.getByTestId('vendors-detail-close');
    this.detailPanel = page.getByTestId('vendors-detail-panel');
    this.detailOverlay = page.getByTestId('vendors-detail-overlay');
    this.detailAssignmentItems = page.getByTestId('vendors-detail-assignment-item');
    this.detailHistorySentences = page
      .getByTestId('vendor-drawer-panel-history')
      .getByTestId('market-history-sentence');
    this.detailContent = page.getByTestId('vendors-detail-content');
    this.detailGiver = page.getByTestId('vendors-detail-giver');
    this.dateFilter = page.getByTestId('vendors-filter-date');
    this.choiceFilter = page.getByTestId('vendors-filter-choice');
    this.dateFilterChip = page.getByTestId('vendors-filter-chip-date');
    this.clearAllFilterButton = page.getByTestId('vendors-filter-chip-clear-all');
    this.summary = page.getByTestId('vendors-summary');
    this.unassignedOnly = page.getByTestId('vendors-filter-unassigned');
    this.exportButton = page.getByTestId('vendors-export-button');
    this.discordStates = page.getByTestId('vendors-list-discord');
    this.discordRow = page.getByTestId('vendors-discord');
    this.discordFilter = page.getByTestId('vendors-discord-filter');
    this.discordChecked = page.getByTestId('vendors-discord-checked');
    this.checkDiscordButton = page.getByTestId('vendors-discord-check');
    this.discordError = page.getByTestId('vendors-discord-error');
    this.giveRolesButton = page.getByTestId('vendors-discord-give');
    this.roleReport = page.getByTestId('vendors-role-report');
    this.roleReportOpen = page.getByTestId('vendors-role-report-open');
    this.roleReportWho = page.getByTestId('vendors-role-report-who-window');
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(marketScreenPath(marketId, 'vendors'));
  }

  async search(term: string): Promise<void> {
    await this.searchInput.fill(term);
  }

  discordStateOf(email: string): Locator {
    return this.vendorListItems.filter({ hasText: email }).getByTestId('vendors-list-discord');
  }

  async clickVendor(index: number): Promise<void> {
    await this.vendorListItems.nth(index).click();
  }

  async scrollDetailToEnd(): Promise<void> {
    await this.detailContent.evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
  }

  async openTab(tab: 'application' | 'assignments' | 'history'): Promise<void> {
    await this.page.getByTestId(`vendor-drawer-tab-${tab}`).click();
    await this.page.getByTestId(`vendor-drawer-panel-${tab}`).waitFor();
  }

  async closeDetail(): Promise<void> {
    await this.detailCloseButton.click();
  }
}
