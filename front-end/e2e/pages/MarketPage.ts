import type { Locator, Page } from '@playwright/test';
import { marketPagePath } from '../helpers/marketScreens';

export class MarketPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async goto(slug: string, query: Record<string, string> = {}) {
    const search = new URLSearchParams(query).toString();
    await this.page.goto(`${marketPagePath(slug)}${search ? `?${search}` : ''}`);
    await this.call
      .or(this.notice)
      .or(this.page.getByTestId('public-map-heading'))
      .or(this.page.getByTestId('page-not-found'))
      .or(this.readFailed)
      .waitFor();
  }

  async renderedText(slug: string): Promise<string> {
    await this.page.goto(marketPagePath(slug));
    await this.page.waitForLoadState('networkidle');
    const text = (await this.page.locator('body').innerText()).trim();
    return text.split(slug).join('<slug>');
  }

  get name(): Locator {
    return this.page.getByTestId('market-page-name');
  }

  get dates(): Locator {
    return this.page.getByTestId('market-page-dates');
  }

  get notFound(): Locator {
    return this.page.getByTestId('market-page-not-found');
  }

  get readFailed(): Locator {
    return this.page.getByTestId('market-page-read-failed');
  }

  get retryButton(): Locator {
    return this.page.getByTestId('market-page-retry');
  }

  get call(): Locator {
    return this.page.getByTestId('market-page-call');
  }

  get applyLink(): Locator {
    return this.page.getByTestId('market-page-apply');
  }

  get signInLink(): Locator {
    return this.page.getByTestId('market-page-sign-in');
  }

  get notice(): Locator {
    return this.page.getByTestId('market-page-notice');
  }

  get noticeLine(): Locator {
    return this.page.getByTestId('market-page-notice-line');
  }

  get vendorLink(): Locator {
    return this.page.getByTestId('market-page-vendor-link');
  }
}
