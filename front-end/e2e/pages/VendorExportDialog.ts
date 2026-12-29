import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { settle } from '../helpers/settle';

export class VendorExportDialog {
  readonly page: Page;

  readonly window: Locator;
  readonly body: Locator;
  readonly tray: Locator;
  readonly summary: Locator;
  readonly filtersSummary: Locator;
  readonly filtersToggle: Locator;
  readonly filters: Locator;
  readonly search: Locator;
  readonly placed: Locator;
  readonly mine: Locator;
  readonly payment: Locator;
  readonly columnsFind: Locator;
  readonly columnsNone: Locator;
  readonly orderRows: Locator;
  readonly orderLabels: Locator;
  readonly preview: Locator;
  readonly previewHeader: Locator;
  readonly previewRows: Locator;
  readonly cartToggle: Locator;
  readonly cancelButton: Locator;
  readonly downloadButton: Locator;

  constructor(page: Page) {
    this.page = page;

    this.window = page.getByTestId('vendor-export-window');
    this.body = page.getByTestId('vendor-export-body');
    this.tray = page.getByTestId('vendor-export-tray');
    this.summary = page.getByTestId('vendor-export-summary');
    this.filtersSummary = page.getByTestId('vendor-export-filters-summary');
    this.filtersToggle = page.getByTestId('vendor-export-filters-toggle');
    this.filters = page.getByTestId('vendor-export-filters');
    this.search = page.getByTestId('vendor-export-search');
    this.placed = page.getByTestId('vendor-export-placed');
    this.mine = page.getByTestId('vendor-export-mine');
    this.payment = page.getByTestId('vendor-export-payment');
    this.columnsFind = page.getByTestId('vendor-export-columns-find');
    this.columnsNone = page.getByTestId('vendor-export-columns-none');
    this.orderRows = page.getByTestId('vendor-export-order-row');
    this.orderLabels = page.getByTestId('vendor-export-order-label');
    this.preview = page.getByTestId('vendor-export-preview');
    this.previewHeader = page.getByTestId('vendor-export-preview-header');
    this.previewRows = page.getByTestId('vendor-export-preview-row');
    this.cartToggle = page.getByTestId('vendor-export-cart-toggle');
    this.cancelButton = page.getByTestId('vendor-export-cancel-button');
    this.downloadButton = page.getByTestId('vendor-export-submit-button');
  }

  async showFilters(): Promise<void> {
    await this.filtersToggle.click();
    await this.filters.waitFor();
  }

  async pressAtTheBodysFoot(control: Locator): Promise<void> {
    await this.body.evaluate((el) => el.scrollTo({ top: 0 }));
    await settle(this.page);
    const hidden = (await control.boundingBox())!;
    const body = (await this.body.boundingBox())!;
    const past = hidden.y + hidden.height - (body.y + body.height);
    await this.body.evaluate((el, by) => el.scrollBy({ top: by }), past);
    await settle(this.page);
    const field = (await control.boundingBox())!;
    await this.page.mouse.click(field.x + 20, field.y + 2);
  }

  status(id: 'open' | 'follow_up' | 'approved' | 'rejected' | 'added'): Locator {
    return this.page.getByTestId(`vendor-export-status-${id}`);
  }

  discordState(
    id: 'has_role' | 'in_server' | 'possible_match' | 'not_found' | 'no_username' | 'check_again',
  ): Locator {
    return this.page.getByTestId(`vendor-export-discord-${id}`);
  }

  answer(key: string): Locator {
    return this.page.getByTestId(`vendor-export-answer-${key}`);
  }

  column(id: string): Locator {
    return this.page.getByTestId(`vendor-export-column-${id}`);
  }

  group(id: 'vendor' | 'answers' | 'assignment' | 'payment' | 'discord'): Locator {
    return this.page.getByTestId(`vendor-export-group-${id}`);
  }

  moveDownButton(id: string): Locator {
    return this.page.getByTestId(`vendor-export-order-down-${id}`);
  }

  async moveUp(id: string): Promise<void> {
    await this.page.getByTestId(`vendor-export-order-up-${id}`).click();
  }

  removeButton(id: string): Locator {
    return this.page.getByTestId(`vendor-export-remove-${id}`);
  }

  async download(): Promise<{ filename: string; text: string }> {
    const download = this.page.waitForEvent('download');
    await this.downloadButton.click();
    const file = await download;
    return {
      filename: file.suggestedFilename(),
      text: readFileSync((await file.path()) as string, 'utf8'),
    };
  }
}
