import { expect, type Locator, type Page } from '@playwright/test';

export class ResultPage {
  readonly page: Page;
  readonly strip: Locator;
  readonly downloadCsvButton: Locator;
  readonly occupiedSeats: Locator;

  constructor(page: Page) {
    this.page = page;
    this.strip = page.getByTestId('result-strip');
    this.downloadCsvButton = page.getByTestId('result-download-csv-button');
    this.occupiedSeats = page.getByTestId('tables-seat-occupied');
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(`/markets/${encodeURIComponent(marketId)}/assignments`);
  }

  async placementsFor(applicantEmail: string): Promise<string[]> {
    const showAll = this.page.getByTestId('tables-show-all');
    if (await showAll.filter({ hasText: 'Show all' }).count()) {
      await showAll.click();
      await expect(showAll).toHaveText('Show fewer');
    }
    const seats = this.page.locator(
      `[data-testid="tables-seat-occupied"][data-vendor-email="${applicantEmail}"]`,
    );
    const codes: string[] = [];
    for (const seat of await seats.all()) {
      const code = await seat
        .locator('xpath=ancestor::*[@data-testid="tables-table-row"]')
        .getAttribute('data-table-code');
      if (code) codes.push(code);
    }
    return codes;
  }
}
