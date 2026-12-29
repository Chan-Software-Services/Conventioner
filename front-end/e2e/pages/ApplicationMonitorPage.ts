import { expect, type Locator, type Page } from '@playwright/test';
import { oneByOnePath } from '../helpers/marketScreens';
import { PersonChooser } from './PersonChooser';

const COUNTED = '(?:open|needing a follow-up|in your share)';

export class ApplicationMonitorPage {
  readonly page: Page;

  readonly panel: Locator;
  readonly loading: Locator;
  readonly empty: Locator;
  readonly done: Locator;
  readonly progress: Locator;
  readonly tally: Locator;
  readonly card: Locator;
  readonly answers: Locator;
  readonly email: Locator;
  readonly status: Locator;
  readonly approveButton: Locator;
  readonly rejectButton: Locator;
  readonly nextButton: Locator;
  readonly decidedOpen: Locator;
  readonly decidedDialog: Locator;
  readonly decidedFind: Locator;
  readonly decidedCount: Locator;
  readonly decidedMore: Locator;
  readonly decidedRows: Locator;
  readonly decidedEmails: Locator;
  readonly decidedReason: Locator;
  readonly shareDone: Locator;
  readonly shareDoneOthers: Locator;
  readonly helpOthersButton: Locator;
  readonly dealtWarning: Locator;
  readonly reviewer: Locator;
  readonly name: Locator;
  readonly heading: Locator;
  readonly notes: Locator;
  readonly undoLine: Locator;
  readonly undoButton: Locator;
  readonly decidedNames: Locator;
  readonly followUpButton: Locator;
  readonly followUpOwner: PersonChooser;
  readonly readOnly: Locator;
  readonly chooseHighlightsButton: Locator;
  readonly chooseHighlightsDialog: Locator;
  readonly chooseHighlightsDone: Locator;

  constructor(page: Page) {
    this.page = page;

    this.panel = page.getByTestId('app-monitor-panel');
    this.loading = page.getByTestId('app-monitor-loading');
    this.empty = page.getByTestId('app-monitor-empty');
    this.done = page.getByTestId('app-monitor-done');
    this.progress = page.getByTestId('app-monitor-progress');
    this.tally = page.getByTestId('app-monitor-tally');
    this.card = page.getByTestId('app-monitor-card');
    this.answers = page.getByTestId('app-monitor-answers');
    this.email = this.card.getByTestId('app-monitor-email');
    this.status = this.card.getByTestId('app-monitor-status');
    this.approveButton = page.getByTestId('app-monitor-approve-button');
    this.rejectButton = page.getByTestId('app-monitor-reject-button');
    this.nextButton = page.getByTestId('app-monitor-next-button');
    this.decidedOpen = page.getByTestId('app-monitor-decided-open');
    this.decidedDialog = page.getByTestId('app-monitor-decided-window');
    this.decidedFind = page.getByTestId('app-monitor-decided-list-find');
    this.decidedCount = page.getByTestId('app-monitor-decided-list-count');
    this.decidedMore = page.getByTestId('app-monitor-decided-list-more');
    this.decidedRows = page.getByTestId('app-monitor-decided-row');
    this.decidedEmails = page.getByTestId('app-monitor-decided-email');
    this.decidedReason = page.getByTestId('app-monitor-decided-reason');
    this.shareDone = page.getByTestId('app-monitor-share-done');
    this.shareDoneOthers = page.getByTestId('app-monitor-share-done-others');
    this.helpOthersButton = page.getByTestId('app-monitor-help-others');
    this.dealtWarning = this.card.getByTestId('app-monitor-dealt-warning');
    this.reviewer = this.card.getByTestId('app-monitor-reviewer');
    this.name = this.card.getByTestId('app-monitor-name');
    this.heading = this.card.getByRole('heading', { level: 2 });
    this.notes = this.card.getByTestId('app-monitor-notes');
    this.undoLine = page.getByTestId('app-monitor-undo');
    this.undoButton = page.getByTestId('app-monitor-undo-button');
    this.decidedNames = page.getByTestId('app-monitor-decided-name');
    this.followUpButton = page.getByTestId('app-monitor-follow-up-button');
    this.followUpOwner = new PersonChooser(page, 'app-monitor-follow-up-owner');
    this.readOnly = page.getByTestId('market-read-only');
    this.chooseHighlightsButton = page.getByTestId('app-monitor-choose-highlights');
    this.chooseHighlightsDialog = page.getByTestId('choose-highlights-window');
    this.chooseHighlightsDone = page.getByTestId('choose-highlights-done');
  }

  decidedRow(applicantEmail: string): Locator {
    return this.decidedRows.filter({ hasText: applicantEmail });
  }

  decidedGiverOf(applicantEmail: string): Locator {
    return this.decidedRow(applicantEmail).getByTestId('app-monitor-decided-giver');
  }

  changeButton(verdict: 'approve' | 'reject', applicantEmail?: string): Locator {
    const scope = applicantEmail ? this.decidedRow(applicantEmail) : this.page;
    return scope.getByTestId(`app-monitor-decided-${verdict}-button`);
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(oneByOnePath(marketId));
  }

  async switchTo(): Promise<void> {
    await this.page.getByTestId('applications-view-one').click();
  }

  async openNotes(): Promise<void> {
    await this.notes.getByTestId('app-monitor-notes-summary').click();
    await expect(this.notes).toHaveAttribute('open', '');
  }

  async openChooseHighlights(): Promise<void> {
    await this.chooseHighlightsButton.click();
    await expect(this.chooseHighlightsDialog).toBeVisible();
    await expect(this.chooseHighlightsDialog.getByTestId('review-highlights')).toBeVisible();
  }

  async waitForLoaded(): Promise<void> {
    await expect(this.panel).toBeVisible();
    await expect(this.loading).toHaveCount(0);
  }

  async remaining(): Promise<number> {
    const text = (await this.progress.textContent()) ?? '';
    return Number(text.match(new RegExp(`of (\\d+) ${COUNTED}`))?.[1] ?? 0);
  }

  async advanceTo(applicantEmail: string): Promise<void> {
    const remaining = await this.remaining();
    for (let seen = 0; seen < remaining; seen += 1) {
      if ((await this.email.textContent())?.trim() === applicantEmail) return;
      await this.nextCard();
    }
    await expect(this.email).toHaveText(applicantEmail);
  }

  async nextCard(): Promise<void> {
    const before = ((await this.email.textContent()) ?? '').trim();
    await this.nextButton.click();
    await expect(this.email).not.toHaveText(before);
  }

  async approve(applicantEmail: string): Promise<void> {
    await this.closeDecided();
    await this.advanceTo(applicantEmail);
    const before = await this.remaining();
    await this.approveButton.click();
    await this.waitForReviewed(applicantEmail, 'Approved', before);
  }

  async reject(applicantEmail: string): Promise<void> {
    await this.closeDecided();
    await this.advanceTo(applicantEmail);
    const before = await this.remaining();
    await this.rejectButton.click();
    await this.waitForReviewed(applicantEmail, 'Rejected', before);
  }

  decidedStatusOf(applicantEmail: string): Locator {
    return this.decidedRows
      .filter({ has: this.page.getByTestId('app-monitor-decided-email').getByText(applicantEmail) })
      .getByTestId('app-monitor-decided-status');
  }

  async queuedEmails(): Promise<string[]> {
    const remaining = await this.remaining();
    const seen: string[] = [];
    for (let i = 0; i < remaining; i += 1) {
      seen.push(((await this.email.textContent()) ?? '').trim());
      if (i < remaining - 1) await this.nextCard();
    }
    return seen;
  }

  private async waitForReviewed(
    applicantEmail: string,
    verdict: string,
    before: number,
  ): Promise<void> {
    if (before > 1) {
      await expect(this.progress).toContainText(new RegExp(`of ${before - 1} ${COUNTED}`));
    } else {
      await expect(this.done.or(this.shareDone)).toBeVisible();
    }
    await this.openDecided();
    await expect(this.decidedStatusOf(applicantEmail)).toHaveText(verdict);
    await this.closeDecided();
  }

  async openDecided(): Promise<void> {
    if (await this.decidedDialog.isVisible()) return;
    await this.decidedOpen.click();
    await expect(this.decidedDialog).toBeVisible();
  }

  async closeDecided(): Promise<void> {
    if (!(await this.decidedDialog.isVisible())) return;
    await this.page.getByTestId('app-monitor-decided-close-button').click();
    await expect(this.decidedDialog).toHaveCount(0);
  }
}
