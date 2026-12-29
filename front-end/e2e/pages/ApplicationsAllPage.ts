import { expect, type Locator, type Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';
import { PersonChooser } from './PersonChooser';

type AllViewFilter =
  'all' | 'undecided' | 'needs_follow_up' | 'reviewer_approved' | 'reviewer_rejected';
type Verdict = 'approve' | 'reject' | 'follow-up';

/**
 * Page object for the All view of a market's applications (E34/F04): every application in a list
 * frame (T223), found by name or address and filtered in the address, a row opening the vendor drawer, and a verdict on a ticked selection.
 */
export class ApplicationsAllPage {
  readonly page: Page;

  readonly rows: Locator;
  readonly mine: Locator;
  /** Mine's label, the box and its words: the line's target. */
  readonly mineLabel: Locator;
  readonly selection: Locator;
  readonly selectAll: Locator;
  readonly selectAllSkipped: Locator;
  readonly confirmWindow: Locator;
  readonly confirmButton: Locator;
  readonly result: Locator;
  readonly skipped: Locator;
  readonly drawer: Locator;
  /** The drawer's close button. */
  readonly drawerClose: Locator;
  readonly drawerVerdict: Locator;
  /** Who gave the opened application its verdict, and when. */
  readonly drawerGiver: Locator;
  readonly drawerHolder: Locator;
  readonly exportButton: Locator;
  /** Why a decided row has no tick, said once over the list (E38/F06/S01). */
  readonly changeReason: Locator;
  /** Why the drawer of a decided application offers no verdict (E38/F06/S01). */
  readonly drawerChangeReason: Locator;
  /** Whose share the opened application is, and the warning on deciding another's (E38/F07/S03). */
  readonly drawerReviewer: Locator;
  readonly drawerDealtWarning: Locator;
  /** What a selection's confirmation says of the ticked rows dealt to others (E38/F07/S03). */
  readonly confirmDealt: Locator;
  /** Whose share the rows show, with reviewers chosen (E38/F07/S04). */
  /** Whose share the rows show: its `field` names the choice, and finds another by typing. */
  readonly assignedTo: PersonChooser;
  readonly rowNames: Locator;
  readonly rowStatuses: Locator;
  /** Every listed row's reviewer line, in the rows' order. */
  readonly rowReviewers: Locator;
  /** The frame's line: how many rows show, of what the filters leave and of every application. */
  readonly count: Locator;
  /** "Find by name or address", there past 12 applications; its words are the address's `search`. */
  readonly find: Locator;
  /** "Show 50 more", while the cap leaves rows off. */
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

  /**
   * Straight to the All view by a saved address, which still names it (E38/F05/S01), and with a
   * `reviewer`, at that share or everyone's (`anyone`) rather than the one the reader lands on.
   */
  async goto(marketId: string, reviewer?: string): Promise<void> {
    const share = reviewer ? `&reviewer=${encodeURIComponent(reviewer)}` : '';
    await this.page.goto(`${marketScreenPath(marketId, 'applications')}?view=all${share}`);
  }

  /** Choose whose share the rows show by typing its words ("Me", "Anyone" or an address). */
  async assignTo(words: string): Promise<void> {
    const { field, options, list } = this.assignedTo;
    await field.fill(words);
    await options.filter({ hasText: words }).first().waitFor();
    await field.press('Enter');
    await list.waitFor({ state: 'detached' });
  }

  /** The shares "Assigned to" offers, in its order: opens its list and leaves it open. */
  async openAssignedTo(): Promise<Locator> {
    await this.assignedTo.field.click();
    return this.assignedTo.options;
  }

  /** Back from the one-by-one review, by its switch. */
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

  /** Close the drawer, and wait for it to slide away: it stays in the page, closed. */
  async closeDrawer(): Promise<void> {
    await this.drawerClose.click();
    await expect(this.drawer).not.toHaveClass(/detail-panel--open/);
  }

  /** A verdict from the drawer of the row opened. */
  drawerButton(verdict: Verdict): Locator {
    return this.page.getByTestId(`applications-all-${verdict}`);
  }

  /** A verdict on what is ticked, confirmed by its count. */
  async decideSelection(verdict: Verdict): Promise<void> {
    await this.page.getByTestId(`applications-all-selection-${verdict}`).click();
  }
}
