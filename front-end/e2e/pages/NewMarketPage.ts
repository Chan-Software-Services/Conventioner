import type { Locator, Page } from '@playwright/test';
import { MARKET_SETUP_URL } from '../helpers/marketScreens';

export class NewMarketPage {
  readonly page: Page;

  readonly overlayBackground: Locator;
  readonly orgSelect: Locator;
  readonly nameInput: Locator;
  readonly submitButton: Locator;
  readonly errorMessage: Locator;
  readonly closeButton: Locator;
  readonly cancelButton: Locator;
  readonly orgOnly: Locator;

  constructor(page: Page) {
    this.page = page;

    this.overlayBackground = page.getByTestId('new-market-background');
    this.orgSelect = page.getByTestId('org-select-dropdown');
    this.nameInput = page.getByTestId('new-market-name-input');
    this.submitButton = page.getByTestId('new-market-submit-button');
    this.errorMessage = page.getByTestId('new-market-error');
    this.closeButton = page.getByTestId('new-market-close-button');
    this.cancelButton = page.getByTestId('new-market-cancel-button');
    this.orgOnly = page.getByTestId('org-select-only');
  }

  async waitForOverlay(): Promise<void> {
    await this.nameInput.waitFor({ state: 'visible', timeout: 5000 });
  }

  async fillMarketName(name: string): Promise<void> {
    await this.nameInput.waitFor({ state: 'visible', timeout: 10000 });
    await this.nameInput.fill(name);
  }

  async choosePath(path: 'form' | 'csv'): Promise<void> {
    await this.page.getByTestId(`new-market-path-${path}`).locator('input').check();
  }

  async clickSubmit(): Promise<void> {
    await this.submitButton.click();
  }

  async selectFirstOrg(): Promise<void> {
    const loaded = this.orgSelect.and(this.page.locator(':enabled'));
    await loaded.or(this.orgOnly).waitFor({ state: 'visible', timeout: 5000 });
    if (await this.orgOnly.isVisible()) return;
    await this.orgSelect.selectOption({ index: 1 });
  }

  async orgOptionLabels(): Promise<string[]> {
    await this.orgSelect.waitFor({ state: 'visible', timeout: 5000 });
    const labels = await this.orgSelect.locator('option:not([disabled])').allTextContents();
    return labels.map((label) => label.trim());
  }

  async waitForSetupRedirect(): Promise<string> {
    await this.page.waitForURL(MARKET_SETUP_URL, { timeout: 15000 });
    const match = new URL(this.page.url()).pathname.match(/^\/markets\/([^/]+)\/setup$/);
    if (!match) throw new Error(`not on a market's setup screen: ${this.page.url()}`);
    return decodeURIComponent(match[1]);
  }
}
