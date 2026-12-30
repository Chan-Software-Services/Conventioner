import type { Locator, Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';

export class PaymentsPage {
  readonly page: Page;

  readonly search: Locator;
  readonly summary: Locator;
  readonly noneShown: Locator;
  readonly vendorsLoading: Locator;
  readonly rows: Locator;
  readonly listCount: Locator;
  readonly showMore: Locator;
  readonly sortButtons: Locator;
  readonly sortList: Locator;
  readonly sortOrder: Locator;

  constructor(page: Page) {
    this.page = page;

    this.search = page.getByTestId('payments-search');
    this.summary = page.getByTestId('payments-summary');
    this.noneShown = page.getByTestId('payments-none-shown');
    this.vendorsLoading = page.getByTestId('payments-vendors-loading');
    this.rows = page.getByTestId('payments-row');
    this.listCount = page.getByTestId('payments-list-count');
    this.showMore = page.getByTestId('payments-list-more');
    this.sortButtons = page.locator('[data-testid^="payments-sort-"]');
    this.sortList = page.getByTestId('payments-sorting-by');
    this.sortOrder = page.getByTestId('payments-sorting-order');
  }

  async goto(marketId: string, query = ''): Promise<void> {
    await this.page.goto(`${marketScreenPath(marketId, 'payments')}${query}`);
    await this.rows.first().waitFor();
  }

  total(figure: string): Locator {
    return this.page.getByTestId(`payments-total-${figure}`);
  }

  filter(state: 'owes' | 'paid' | 'over'): Locator {
    return this.page.getByTestId(`payments-show-${state}`);
  }

  sort(column: 'vendor' | 'owed' | 'paid' | 'difference'): Locator {
    return this.page.getByTestId(`payments-sort-${column}`);
  }

  columnSortedBy(order: 'ascending' | 'descending'): Locator {
    return this.page.getByTestId('payments-list').locator(`th[aria-sort="${order}"]`);
  }

  async recordPayment(amount: string): Promise<void> {
    await this.page.getByTestId('payment-record').click();
    const dialog = this.page.getByTestId('record-payment-window');
    await dialog.waitFor();
    await this.page.getByTestId('record-payment-amount').fill(amount);
    await this.page.getByTestId('record-payment-submit-button').click();
    await dialog.waitFor({ state: 'hidden' });
  }

  async closeDrawer(): Promise<void> {
    const close = this.page.getByTestId('vendors-detail-close');
    await close.click();
    await close.waitFor({ state: 'hidden' });
  }
}
