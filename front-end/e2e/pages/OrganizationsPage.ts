import { expect, type Locator, type Page } from '@playwright/test';

export class OrganizationsPage {
  readonly page: Page;

  readonly createButton: Locator;
  readonly orgCards: Locator;
  readonly manageButtons: Locator;
  readonly findInput: Locator;
  readonly listCount: Locator;

  readonly createOverlayBackground: Locator;
  readonly createNameInput: Locator;
  readonly createSubmitButton: Locator;
  readonly createError: Locator;

  readonly manageOverlayBackground: Locator;
  readonly renameInput: Locator;
  readonly renameSaveButton: Locator;
  readonly renameError: Locator;
  readonly addAdminButton: Locator;
  readonly addAdminInput: Locator;
  readonly addAdminSubmit: Locator;
  readonly addAdminCancel: Locator;
  readonly addAdminError: Locator;
  readonly addAdminSent: Locator;
  readonly addMemberButton: Locator;
  readonly addMemberInput: Locator;
  readonly addMemberSubmit: Locator;
  readonly addMemberCancel: Locator;
  readonly addMemberError: Locator;
  readonly addMemberSent: Locator;
  readonly invited: Locator;
  readonly invitedRows: Locator;
  readonly invitedWithdrawButtons: Locator;
  readonly withdrawConfirm: Locator;
  readonly withdrawConsequence: Locator;
  readonly withdrawError: Locator;
  readonly withdrawConfirmButton: Locator;
  readonly withdrawCancelButton: Locator;
  readonly removeUserButtons: Locator;
  readonly removeMemberButtons: Locator;
  readonly admins: Locator;
  readonly members: Locator;
  readonly removeConfirm: Locator;
  readonly removeConsequence: Locator;
  readonly removeConfirmButton: Locator;
  readonly removeCancelButton: Locator;
  readonly makeMemberButtons: Locator;
  readonly makeAdminButtons: Locator;
  readonly placeChange: Locator;
  readonly placeChangeText: Locator;
  readonly placeChangeConfirmButton: Locator;
  readonly placeChangeCancelButton: Locator;
  readonly deleteButton: Locator;
  readonly deleteConfirmButton: Locator;
  readonly deleteCancelButton: Locator;
  readonly deleteWindow: Locator;
  readonly deleteBlocked: Locator;
  readonly doomedMarkets: Locator;
  readonly blockingMarkets: Locator;
  readonly manageWindow: Locator;
  readonly manageError: Locator;
  readonly manageCloseButton: Locator;
  readonly peopleLoading: Locator;
  readonly adminEmails: Locator;
  readonly memberEmails: Locator;
  readonly membersFind: Locator;
  readonly membersCount: Locator;
  readonly membersMore: Locator;

  readonly history: Locator;
  readonly historyToggle: Locator;
  readonly historyEntries: Locator;
  readonly historySentences: Locator;
  readonly historyBox: Locator;
  readonly historyBoxShadeBottom: Locator;
  readonly historySentinel: Locator;

  readonly defaultsOpen: Locator;
  readonly defaultsWindow: Locator;
  readonly defaultsBody: Locator;
  readonly defaultsClose: Locator;
  readonly defaultsSummary: Locator;
  readonly defaultsReset: Locator;
  readonly defaultsResetConfirm: Locator;
  readonly defaultsReadOnly: Locator;
  readonly defaultSelects: Locator;
  readonly defaultChanges: Locator;
  readonly defaultChangesBox: Locator;
  readonly defaultConfirm: Locator;

  constructor(page: Page) {
    this.page = page;

    this.createButton = page.getByTestId('organizations-create-button');
    this.orgCards = page.getByTestId('organization-card');
    this.manageButtons = page.getByTestId('organizations-manage-button');
    this.findInput = page.getByTestId('organizations-list-find');
    this.listCount = page.getByTestId('organizations-list-count');

    this.createOverlayBackground = page.getByTestId('organizations-overlay-background');
    this.createNameInput = page.getByTestId('organizations-create-name-input');
    this.createSubmitButton = page.getByTestId('organizations-create-submit-button');
    this.createError = page.getByTestId('organizations-create-error');

    this.manageOverlayBackground = page.getByTestId('manage-org-background');
    this.manageWindow = page.getByTestId('manage-org-window');
    this.manageError = page.getByTestId('manage-org-error');
    this.manageCloseButton = page.getByTestId('manage-org-close-button');
    this.renameInput = page.getByTestId('manage-org-rename-input');
    this.renameSaveButton = page.getByTestId('manage-org-rename-save-button');
    this.renameError = page.getByTestId('manage-org-rename-error');
    this.addAdminButton = page.getByTestId('manage-org-add-admin-button');
    this.addAdminInput = page.getByTestId('manage-org-add-admin-input');
    this.addAdminSubmit = page.getByTestId('manage-org-add-admin-submit');
    this.addMemberButton = page.getByTestId('manage-org-add-member-button');
    this.addMemberInput = page.getByTestId('manage-org-add-member-input');
    this.addMemberSubmit = page.getByTestId('manage-org-add-member-submit');
    this.addAdminCancel = page.getByTestId('manage-org-add-admin-cancel');
    this.addAdminError = page.getByTestId('manage-org-add-admin-error');
    this.addAdminSent = page.getByTestId('manage-org-add-admin-sent');
    this.addMemberCancel = page.getByTestId('manage-org-add-member-cancel');
    this.addMemberError = page.getByTestId('manage-org-add-member-error');
    this.addMemberSent = page.getByTestId('manage-org-add-member-sent');
    this.invited = page.getByTestId('manage-org-invited');
    this.invitedRows = page.getByTestId('manage-org-invited-row');
    this.invitedWithdrawButtons = page.getByTestId('manage-org-invited-withdraw');
    this.withdrawConfirm = page.getByTestId('manage-org-withdraw-window');
    this.withdrawConsequence = page.getByTestId('manage-org-withdraw-consequence');
    this.withdrawError = page.getByTestId('manage-org-withdraw-error');
    this.withdrawConfirmButton = page.getByTestId('manage-org-withdraw-submit-button');
    this.withdrawCancelButton = page.getByTestId('manage-org-withdraw-cancel-button');
    this.removeUserButtons = page.getByTestId('manage-org-remove-user-button');
    this.removeMemberButtons = page.getByTestId('manage-org-remove-member-button');
    this.admins = page.getByTestId('manage-org-admins');
    this.members = page.getByTestId('manage-org-members');
    this.removeConfirm = page.getByTestId('manage-org-remove-window');
    this.removeConsequence = page.getByTestId('manage-org-remove-consequence');
    this.removeConfirmButton = page.getByTestId('manage-org-remove-submit-button');
    this.removeCancelButton = page.getByTestId('manage-org-remove-cancel-button');
    this.makeMemberButtons = page.getByTestId('manage-org-make-member-button');
    this.makeAdminButtons = page.getByTestId('manage-org-make-admin-button');
    this.placeChange = page.getByTestId('manage-org-place-change-window');
    this.placeChangeText = page.getByTestId('manage-org-place-change-text');
    this.placeChangeConfirmButton = page.getByTestId('manage-org-place-change-submit-button');
    this.placeChangeCancelButton = page.getByTestId('manage-org-place-change-cancel-button');
    this.deleteButton = page.getByTestId('manage-org-delete-button');
    this.deleteConfirmButton = page.getByTestId('delete-org-submit-button');
    this.deleteCancelButton = page.getByTestId('delete-org-cancel-button');
    this.deleteWindow = page.getByTestId('delete-org-window');
    this.deleteBlocked = page.getByTestId('delete-org-blocked');
    this.doomedMarkets = page.getByTestId('delete-org-doomed-market');
    this.blockingMarkets = page.getByTestId('delete-org-blocking-market');
    this.peopleLoading = page.getByTestId(/^manage-org-(admin|member)-list-loading$/);
    this.adminEmails = this.manageWindow.getByTestId('manage-org-admin-email');
    this.memberEmails = this.manageWindow.getByTestId('manage-org-member-email');
    this.membersFind = page.getByTestId('manage-org-member-list-find');
    this.membersCount = page.getByTestId('manage-org-member-list-count');
    this.membersMore = page.getByTestId('manage-org-member-list-more');

    this.history = page.getByTestId('manage-org-history');
    this.historyToggle = page.getByTestId('manage-org-history-toggle');
    this.historyEntries = page.getByTestId('org-history-entry');
    this.historySentences = page.getByTestId('org-history-sentence');
    this.historyBox = page.getByTestId('org-history-box');
    this.historyBoxShadeBottom = page.getByTestId('org-history-box-shade-bottom');
    this.historySentinel = page.getByTestId('org-history-sentinel');

    this.defaultsOpen = page.getByTestId('manage-org-permissions-open');
    this.defaultsWindow = page.getByTestId('manage-org-permissions-window');
    this.defaultsBody = page.getByTestId('manage-org-permissions-body');
    this.defaultsClose = page.getByTestId('manage-org-permissions-close-button');
    this.defaultsSummary = page.getByTestId('manage-org-permissions-summary');
    this.defaultsReset = page.getByTestId('manage-org-permissions-reset');
    this.defaultsResetConfirm = page.getByTestId('manage-org-permissions-reset-confirm-window');
    this.defaultsReadOnly = page.getByTestId('manage-org-permissions-read-only');
    this.defaultSelects = page.getByTestId('manage-org-permission-select');
    this.defaultChanges = page.getByTestId('manage-org-permission-change');
    this.defaultChangesBox = page.getByTestId('manage-org-permission-changes-box');
    this.defaultConfirm = page.getByTestId('manage-org-permission-confirm-window');
  }

  async goto(): Promise<void> {
    await this.page.goto('/organizations');
  }

  async waitForLoaded(): Promise<void> {
    await this.page.waitForSelector('.organizations-view', { timeout: 10000 });
  }

  async findCard(name: string): Promise<Locator> {
    await expect(this.createNameInput).toBeHidden();
    await expect(this.listCount).toBeVisible({ timeout: 10000 });
    if (await this.findInput.isVisible()) await this.findInput.fill(name);
    const card = this.orgCards.filter({ hasText: name });
    await expect(card.first()).toBeVisible({ timeout: 10000 });
    return card;
  }

  async clickCreate(): Promise<void> {
    await this.createButton.click();
  }

  async fillOrgName(name: string): Promise<void> {
    await this.createNameInput.fill(name);
  }

  async submitCreate(): Promise<void> {
    await this.createSubmitButton.click();
  }

  async createOrg(name: string): Promise<void> {
    await this.clickCreate();
    await this.fillOrgName(name);
    await this.submitCreate();
  }

  async clickManage(): Promise<void> {
    await this.manageButtons.first().click();
  }

  async waitForManageOverlay(): Promise<void> {
    await this.manageWindow.waitFor({ state: 'visible', timeout: 5000 });
    await this.waitForPeopleRead();
  }

  async waitForPeopleRead(): Promise<void> {
    await expect(this.peopleLoading).toHaveCount(0);
  }

  async renameOrg(newName: string): Promise<void> {
    await this.renameInput.clear();
    await this.renameInput.fill(newName);
    await this.renameSaveButton.click();
  }

  async inviteAdmin(email: string): Promise<void> {
    await this.inviteFrom(this.addAdminButton, this.addAdminInput, this.addAdminSubmit, email);
  }

  async inviteMember(email: string): Promise<void> {
    await this.inviteFrom(this.addMemberButton, this.addMemberInput, this.addMemberSubmit, email);
  }

  private async inviteFrom(opener: Locator, input: Locator, submit: Locator, email: string) {
    await opener.or(input).first().waitFor();
    if (await opener.isVisible()) await opener.click();
    await input.fill(email);
    await submit.click();
  }

  invitation(email: string): Locator {
    return this.invitedRows.filter({ hasText: email });
  }

  withdrawButton(email: string): Locator {
    return this.invitation(email).getByTestId('manage-org-invited-withdraw');
  }

  async withdraw(email: string): Promise<void> {
    await this.withdrawButton(email).click();
    await this.withdrawConfirmButton.click();
    await this.withdrawConfirm.waitFor({ state: 'detached' });
  }

  async confirmRemove(): Promise<void> {
    await this.removeConfirmButton.click();
  }

  placeChangeButton(email: string, to: 'admin' | 'member'): Locator {
    const buttons = to === 'member' ? this.makeMemberButtons : this.makeAdminButtons;
    return buttons.filter({ hasText: email });
  }

  async openHistory(): Promise<void> {
    await this.historyToggle.click();
    await this.page.getByTestId('org-history').waitFor();
  }

  async scrollHistoryToEnd(): Promise<void> {
    await this.historyBox.evaluate((box) => {
      box.scrollIntoView({ block: 'nearest' });
      box.scrollTop = box.scrollHeight;
    });
  }

  async openHistoryEntry(index: number): Promise<Locator> {
    const entry = this.historyEntries.nth(index);
    await entry.getByTestId('org-history-toggle').click();
    return entry.getByTestId('org-history-changes');
  }

  async showDefaults(): Promise<void> {
    await this.defaultsOpen.click();
    await this.defaultsWindow.waitFor();
  }

  defaultRow(actionId: string): Locator {
    return this.page.getByTestId(`manage-org-permission-row-${actionId}`);
  }

  defaultSelect(actionId: string): Locator {
    return this.defaultRow(actionId).getByTestId('manage-org-permission-select');
  }

  defaultRole(actionId: string): Locator {
    return this.defaultRow(actionId).getByTestId('manage-org-permission-role');
  }

  defaultSource(actionId: string): Locator {
    return this.defaultRow(actionId).getByTestId('manage-org-permission-source');
  }

  async chooseDefault(actionId: string, role: string): Promise<void> {
    await this.defaultSelect(actionId).focus();
    await this.defaultSelect(actionId).selectOption(role);
  }

  async confirmDefault(): Promise<void> {
    await this.page.getByTestId('manage-org-permission-confirm-submit-button').click();
  }

  async clickDelete(): Promise<void> {
    await this.deleteButton.click();
  }

  async confirmDelete(): Promise<void> {
    await this.deleteConfirmButton.click();
  }

  async cancelDelete(): Promise<void> {
    await this.deleteCancelButton.click();
  }

  async deleteOrg(): Promise<void> {
    await this.clickDelete();
    await this.deleteWindow.waitFor({ state: 'visible', timeout: 5000 });
    await this.deleteConfirmButton.waitFor({ state: 'visible', timeout: 5000 });
    await expect(this.deleteConfirmButton).toBeEnabled({ timeout: 10000 });
    await this.confirmDelete();
  }
}
