import { expect, type Locator, type Page } from '@playwright/test';

export class MarketsPage {
  readonly page: Page;
  readonly searchInput: Locator;
  readonly orgSelect: Locator;
  readonly sortSelect: Locator;
  readonly resultCount: Locator;
  readonly noMatch: Locator;
  readonly clearFiltersButton: Locator;
  readonly cardNames: Locator;

  constructor(page: Page) {
    this.page = page;
    this.searchInput = page.getByTestId('markets-search-input');
    this.orgSelect = page.getByTestId('markets-org-select');
    this.sortSelect = page.getByTestId('markets-sort-select');
    this.resultCount = page.getByTestId('markets-result-count');
    this.noMatch = page.getByTestId('markets-no-match');
    this.clearFiltersButton = page.getByTestId('markets-clear-filters-button');
    this.cardNames = page.getByTestId('market-card-name');
  }

  async goto(query = ''): Promise<void> {
    await this.page.goto(`/markets${query}`);
    await expect(this.resultCount).toBeVisible();
  }

  async narrowTo(name: string): Promise<void> {
    await expect(this.resultCount).toBeVisible();
    if (await this.searchInput.isVisible()) await this.searchInput.fill(name);
    await expect(this.card(name).first()).toBeVisible({ timeout: 10000 });
  }

  phaseToggle(phase: string): Locator {
    return this.page.getByTestId(`markets-phase-toggle-${phase}`);
  }

  async offeredPhases(): Promise<string[]> {
    const ids = await this.page
      .locator('[data-testid^="markets-phase-toggle-"]')
      .evaluateAll((toggles) => toggles.map((toggle) => toggle.getAttribute('data-testid') ?? ''));
    return ids.map((id) => id.replace('markets-phase-toggle-', ''));
  }

  get pressedPhases(): Locator {
    return this.page.locator('[data-testid^="markets-phase-toggle-"][aria-pressed="true"]');
  }

  async expectNames(names: string[]): Promise<void> {
    await expect(this.cardNames).toHaveText(names);
  }

  card(name: string): Locator {
    return this.page.getByTestId('market-card').filter({ hasText: name });
  }

  async openMarket(name: string): Promise<void> {
    await this.card(name).click();
  }
}
