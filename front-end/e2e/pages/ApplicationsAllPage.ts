import { expect, type Locator, type Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';
import { PersonChooser } from './PersonChooser';

type AllViewFilter =
  'all' | 'undecided' | 'needs_follow_up' | 'reviewer_approved' | 'reviewer_rejected';
type Verdict = 'approve' | 'reject' | 'follow-up';

export class ApplicationsAllPage {
  readonly page: Page;

  readonly rows: Locator;
  readonly mine: Locator;
  readonly mineLabel: Locator;
  readonly selection: Locator;
  readonly selectAll: Locator;
  readonly selectAllSkipped: Locator;
  readonly confirmWindow: Locator;
  readonly confirmButton: Locator;
  readonly result: Locator;
  readonly skipped: Locator;
  readonly drawer: Locator;
  readonly drawerClose: Locator;
  readonly drawerVerdict: Locator;
  readonly drawerGiver: Locator;
  readonly drawerHolder: Locator;
  readonly exportButton: Locator;
  readonly changeReason: Locator;
  readonly drawerChangeReason: Locator;
  readonly drawerReviewer: Locator;
  readonly drawerDealtWarning: Locator;
  readonly confirmDealt: Locator;
  readonly assignedTo: PersonChooser;
  readonly rowNames: Locator;
  readonly rowStatuses: Locator;
  readonly rowReviewers: Locator;
  readonly count: Locator;
  readonly find: Locator;
  readonly more: Locator;

  constructor(page: Page) {
    this.page = page;
    this.rows = page.getByTestId('applications-all-row');
    this.mine = page.getByTestId('applications-all-mine');
    this.mineLabel = page.getByTestId('applications-all-mine-label');
    this.selection = page.getByTestId('applications-all-selection');
    this.selectAll = page.getByTestId('applications-all-select-all');
    this.selectAllSkipped = page.getByTestId('applications-all-select-all-skipped');
    this.confirmWindow = page.getByTestId('applications-all-confirm-window');
    this.confirmButton = page.getByTestId('applications-all-confirm-submit-button');
    this.result = page.getByTestId('applications-all-result');
    this.skipped = page.getByTestId('applications-all-skipped');
    this.drawer = page.getByTestId('vendors-detail-panel');
    this.drawerClose = page.getByTestId('vendors-detail-close');
    this.drawerVerdict = page.getByTestId('applications-all-drawer-verdict');
    this.drawerGiver = page.getByTestId('applications-all-drawer-giver');
    this.drawerHolder = page.getByTestId('applications-all-drawer-holder');
    this.exportButton = page.getByTestId('applications-all-export-button');
    this.changeReason = page.getByTestId('applications-all-change-reason');
    this.drawerChangeReason = page.getByTestId('applications-all-drawer-change-reason');
    this.drawerReviewer = page.getByTestId('applications-all-drawer-reviewer');
    this.drawerDealtWarning = page.getByTestId('applications-all-drawer-dealt-warning');
    this.confirmDealt = page.getByTestId('applications-all-confirm-dealt');
    this.assignedTo = new PersonChooser(page, 'applications-all-assigned-to');
    this.rowNames = this.rows.getByTestId('applications-all-name');
    this.rowStatuses = this.rows.getByTestId('applications-all-status');
    this.rowReviewers = this.rows.getByTestId('applications-all-reviewer');
    this.count = page.getByTestId('applications-all-list-count');
    this.find = page.getByTestId('applications-all-list-find');
    this.more = page.getByTestId('applications-all-list-more');
  }

  async goto(marketId: string, reviewer?: string): Promise<void> {
    const share = reviewer ? `&reviewer=${encodeURIComponent(reviewer)}` : '';
    await this.page.goto(`${marketScreenPath(marketId, 'applications')}?view=all${share}`);
  }

  async assignTo(words: string): Promise<void> {
    const { field, options, list } = this.assignedTo;
    await field.fill(words);
    await options.filter({ hasText: words }).first().waitFor();
    await field.press('Enter');
    await list.waitFor({ state: 'detached' });
  }

  async openAssignedTo(): Promise<Locator> {
    await this.assignedTo.field.click();
    return this.assignedTo.options;
  }

  async switchTo(): Promise<void> {
    await this.page.getByTestId('applications-view-all').click();
  }

  row(email: string): Locator {
    return this.rows.filter({ hasText: email });
  }

  statusOf(email: string): Locator {
    return this.row(email).getByTestId('applications-all-status');
  }

  giverOf(email: string): Locator {
    return this.row(email).getByTestId('applications-all-giver');
  }

  reviewerOf(email: string): Locator {
    return this.row(email).getByTestId('applications-all-reviewer');
  }

  ownerOf(email: string): Locator {
    return this.row(email).getByTestId('applications-all-owner');
  }

  holders(): Locator {
    return this.page.getByTestId('applications-all-holder');
  }

  tickOf(email: string): Locator {
    return this.row(email).getByTestId('applications-all-tick');
  }

  async filter(by: AllViewFilter): Promise<void> {
    await this.page.getByTestId(`applications-all-filter-${by}`).click();
  }

  async open(email: string): Promise<void> {
    await this.row(email).getByRole('button').click();
    await this.drawer.waitFor();
  }

  async closeDrawer(): Promise<void> {
    await this.drawerClose.click();
    await expect(this.drawer).not.toHaveClass(/detail-panel--open/);
  }

  drawerButton(verdict: Verdict): Locator {
    return this.page.getByTestId(`applications-all-${verdict}`);
  }

  async decideSelection(verdict: Verdict): Promise<void> {
    await this.page.getByTestId(`applications-all-selection-${verdict}`).click();
  }
}
