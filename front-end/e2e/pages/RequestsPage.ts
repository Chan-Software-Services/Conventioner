import type { Locator, Page } from '@playwright/test';
import { marketScreenPath } from '../helpers/marketScreens';

/**
 * Page object for a market's requests (`/markets/:marketId/requests`, T874): every vendor's
 * request, the ones still to handle first, each with the organizer's note and who handled it.
 */
export class RequestsPage {
  readonly page: Page;

  readonly root: Locator;
  readonly rows: Locator;
  readonly empty: Locator;
  readonly search: Locator;
  readonly summary: Locator;
  readonly noneShown: Locator;
  readonly outstanding: Locator;
  readonly handled: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('market-requests');
    this.rows = page.getByTestId('market-requests-row');
    this.empty = page.getByTestId('market-requests-empty');
    this.search = page.getByTestId('market-requests-search');
    this.summary = page.getByTestId('market-requests-summary');
    this.noneShown = page.getByTestId('market-requests-none-shown');
    this.outstanding = page.getByTestId('market-requests-section-outstanding');
    this.handled = page.getByTestId('market-requests-section-handled');
  }

  /** Open the page and wait for what it says: the rows, or that there are none. */
  async goto(marketId: string, query = ''): Promise<void> {
    await this.page.goto(`${marketScreenPath(marketId, 'requests')}${query}`);
    await this.rows.first().or(this.empty).waitFor();
  }

  /** The row of the vendor at `email`. */
  row(email: string): Locator {
    return this.page.locator(`[data-testid="market-requests-row"][data-email="${email}"]`);
  }

  markHandled(email: string): Locator {
    return this.row(email).getByTestId('market-requests-mark-handled');
  }

  takeBack(email: string): Locator {
    return this.row(email).getByTestId('market-requests-take-back');
  }
}
