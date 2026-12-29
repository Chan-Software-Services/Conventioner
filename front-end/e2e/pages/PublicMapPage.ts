import type { Locator, Page } from '@playwright/test';
import { marketPagePath } from '../helpers/marketScreens';

export class PublicMapPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async goto(slug: string, query: Record<string, string> = {}) {
    const search = new URLSearchParams(query).toString();
    await this.page.goto(`${marketPagePath(slug)}${search ? `?${search}` : ''}`);
    await this.heading
      .or(this.page.getByTestId('page-not-found'))
      .or(this.page.getByTestId('public-map-read-failed'))
      .or(this.page.getByTestId('market-page-notice'))
      .waitFor();
  }

  get root(): Locator {
    return this.page.getByTestId('public-map');
  }

  get loading(): Locator {
    return this.page.getByTestId('public-map-loading');
  }

  get readFailed(): Locator {
    return this.page.getByTestId('public-map-read-failed');
  }

  get heading(): Locator {
    return this.page.getByTestId('public-map-heading');
  }

  get notFound(): Locator {
    return this.page.getByTestId('public-map-not-found');
  }

  get daySelect(): Locator {
    return this.page.getByTestId('public-map-day-select');
  }

  get locationSelect(): Locator {
    return this.page.getByTestId('public-map-location-select');
  }

  get dayMap(): Locator {
    return this.page.getByTestId('public-map-map');
  }

  get hall(): Locator {
    return this.page.getByTestId('public-map-hall');
  }

  get sectionLegend(): Locator {
    return this.page.getByTestId('public-map-legend');
  }

  get sectionLegendItems(): Locator {
    return this.page.getByTestId('public-map-legend-item');
  }

  get map(): Locator {
    return this.page.getByTestId('layout-map');
  }

  get mapImage(): Locator {
    return this.page.getByTestId('layout-map-image');
  }

  get zoomIn(): Locator {
    return this.page.getByTestId('day-map-zoom-in');
  }

  table(code: string, half?: 'left' | 'right'): Locator {
    const name = half ? `${code}, Standard 6 ft, ${half} half` : `${code}, Standard 6 ft`;
    return this.map.getByRole('button', { name });
  }

  get targets(): Locator {
    return this.map.getByRole('button');
  }

  get bubble(): Locator {
    return this.page.getByTestId('public-map-bubble');
  }

  get card(): Locator {
    return this.page.getByTestId('public-map-card');
  }

  get cardScroller(): Locator {
    return this.page.getByTestId('public-map-card-scroller');
  }

  get cardCode(): Locator {
    return this.card.getByTestId('public-map-card-code');
  }

  get cardHall(): Locator {
    return this.card.getByTestId('public-map-card-hall');
  }

  get cardClose(): Locator {
    return this.card.getByTestId('public-map-card-close');
  }

  get cardWhole(): Locator {
    return this.card.getByTestId('public-map-card-whole');
  }

  get cardHalves(): Locator {
    return this.card.getByTestId('public-map-card-half');
  }

  get cardNames(): Locator {
    return this.card.getByTestId('public-map-card-name');
  }

  get cardWebsites(): Locator {
    return this.card.getByTestId('public-map-card-website');
  }

  get cardInstagrams(): Locator {
    return this.card.getByTestId('public-map-card-instagram');
  }

  get search(): Locator {
    return this.page.getByTestId('public-map-find');
  }

  get searchInput(): Locator {
    return this.page.getByTestId('public-map-find-input');
  }

  get searchList(): Locator {
    return this.page.getByTestId('public-map-find-list');
  }

  get searchOptions(): Locator {
    return this.page.getByTestId('public-map-find-option');
  }

  get searchNone(): Locator {
    return this.page.getByTestId('public-map-find-none');
  }

  get vendorsPanel(): Locator {
    return this.page.getByTestId('public-map-vendors');
  }

  get vendorsList(): Locator {
    return this.page.getByTestId('public-map-vendors-list');
  }

  get vendorsFade(): Locator {
    return this.page.getByTestId('public-map-vendors-fade');
  }

  get vendors(): Locator {
    return this.page.getByTestId('public-map-vendor');
  }

  vendorName(row: Locator): Locator {
    return row.getByTestId('public-map-vendor-name');
  }

  vendorCode(row: Locator): Locator {
    return row.getByTestId('public-map-vendor-code');
  }

  async view(): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = (await this.map.getAttribute('viewBox'))!.split(' ').map(Number);
    return { x: box[0], y: box[1], width: box[2], height: box[3] };
  }
}
