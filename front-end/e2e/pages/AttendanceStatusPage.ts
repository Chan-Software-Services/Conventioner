import { marketScreenPath } from '../helpers/marketScreens';
import type { Locator, Page } from '@playwright/test';
import { PersonChooser } from './PersonChooser';

export class AttendanceStatusPage {
  readonly page: Page;
  readonly summary: Locator;
  readonly rows: Locator;
  readonly filters: Locator;
  readonly search: Locator;
  readonly mapSearch: PersonChooser;
  readonly tools: Locator;
  readonly toolbar: Locator;
  readonly bar: Locator;
  readonly dateSelect: Locator;
  readonly locationSelect: Locator;
  readonly readOnly: Locator;
  readonly unseatedHeading: Locator;
  readonly checkIns: Locator;
  readonly undos: Locator;
  readonly checkOuts: Locator;
  readonly checkOutUndos: Locator;
  readonly updated: Locator;
  readonly refresh: Locator;
  readonly refreshError: Locator;
  readonly print: Locator;
  readonly printSheet: Locator;
  readonly printRows: Locator;
  readonly doorCodeButton: Locator;
  readonly doorCode: Locator;
  readonly doorCodeScroller: Locator;
  readonly doorCodeMade: Locator;
  readonly doorCodeMarket: Locator;
  readonly doorCodeValue: Locator;
  readonly doorCodeInstruction: Locator;
  readonly doorCodeQr: Locator;
  readonly doorCodeMake: Locator;
  readonly doorCodePrint: Locator;
  readonly doorCodeNew: Locator;
  readonly doorCodeClose: Locator;
  readonly newCodeConfirm: Locator;
  readonly newCodeConfirmButton: Locator;
  readonly newCodeCancel: Locator;
  readonly viewList: Locator;
  readonly viewMap: Locator;
  readonly dayMap: Locator;
  readonly mapFrame: Locator;
  readonly map: Locator;
  readonly legend: Locator;
  readonly mapNote: Locator;
  readonly mapUnseated: Locator;
  readonly mapOffLayout: Locator;
  readonly mapNone: Locator;
  readonly mapImage: Locator;
  readonly mapImageLoading: Locator;
  readonly mapImageFailed: Locator;
  readonly drawer: Locator;
  readonly drawerEmail: Locator;
  readonly drawerClose: Locator;

  constructor(page: Page) {
    this.page = page;
    this.summary = page.getByTestId('attendance-summary');
    this.rows = page.getByTestId('attendance-row');
    this.filters = page.getByTestId('attendance-bar').locator('[data-testid^="attendance-show-"]');
    this.search = page.getByTestId('attendance-search');
    this.mapSearch = new PersonChooser(page, 'attendance-map-search');
    this.tools = page.getByTestId('attendance-tools');
    this.toolbar = page.getByTestId('attendance-toolbar');
    this.bar = page.getByTestId('attendance-bar');
    this.dateSelect = page.getByTestId('attendance-date-select');
    this.locationSelect = page.getByTestId('attendance-location-select');
    this.unseatedHeading = page.getByTestId('attendance-unseated-heading');
    this.readOnly = page.getByTestId('market-read-only');
    this.checkIns = page.getByTestId('attendance-check-in');
    this.undos = page.getByTestId('attendance-undo');
    this.checkOuts = page.getByTestId('attendance-check-out');
    this.checkOutUndos = page.getByTestId('attendance-undo-check-out');
    this.updated = page.getByTestId('attendance-updated');
    this.refresh = page.getByTestId('attendance-refresh');
    this.refreshError = page.getByTestId('attendance-refresh-error');
    this.print = page.getByTestId('attendance-print');
    this.printSheet = page.getByTestId('attendance-print-sheet');
    this.printRows = page.getByTestId('attendance-print-row');
    this.doorCodeButton = page.getByTestId('attendance-door-code');
    this.doorCode = page.getByTestId('door-code');
    this.doorCodeScroller = page.getByTestId('door-code-scroll');
    this.doorCodeMade = page.getByTestId('door-code-made');
    this.doorCodeMarket = page.getByTestId('door-code-market');
    this.doorCodeValue = page.getByTestId('door-code-value');
    this.doorCodeInstruction = page.getByTestId('door-code-instruction');
    this.doorCodeQr = page.getByTestId('door-code-qr');
    this.doorCodeMake = page.getByTestId('door-code-make');
    this.doorCodePrint = page.getByTestId('door-code-print');
    this.doorCodeNew = page.getByTestId('door-code-new');
    this.doorCodeClose = page.getByTestId('door-code-close');
    this.newCodeConfirm = page.getByTestId('door-code-new-confirm-window');
    this.newCodeConfirmButton = page.getByTestId('door-code-new-confirm-submit-button');
    this.newCodeCancel = page.getByTestId('door-code-new-confirm-cancel-button');
    this.viewList = page.getByTestId('attendance-view-list');
    this.viewMap = page.getByTestId('attendance-view-map');
    this.dayMap = page.getByTestId('attendance-map');
    this.mapFrame = this.dayMap.getByTestId('day-map-frame');
    this.map = this.dayMap.getByTestId('layout-map');
    this.legend = this.dayMap.getByTestId('day-map-legend-item');
    this.mapNote = page.getByTestId('attendance-map-note');
    this.mapUnseated = page.getByTestId('attendance-map-unseated');
    this.mapOffLayout = page.getByTestId('attendance-map-off-layout');
    this.mapNone = page.getByTestId('attendance-map-none');
    this.mapImage = this.map.getByTestId('layout-map-image');
    this.mapImageLoading = page.getByTestId('attendance-map-image-loading');
    this.mapImageFailed = page.getByTestId('attendance-map-image-failed');
    this.drawer = page.getByTestId('vendors-detail-panel');
    this.drawerEmail = page.getByTestId('vendors-detail-email');
    this.drawerClose = page.getByTestId('vendors-detail-close');
  }

  mapTable(code: string, half?: 'left' | 'right'): Locator {
    const name = half ? `${code}, Standard 6 ft, ${half} half` : `${code}, Standard 6 ft`;
    return this.map.getByRole('button', { name });
  }

  async tone(
    code: string,
    half?: 'left' | 'right',
  ): Promise<'filled' | 'checkedOut' | 'outlined' | 'free'> {
    const target = this.mapTable(code, half);
    const shape = half
      ? target.locator('path').first()
      : target.getByTestId('layout-table-top').first();
    const fill = (await shape.getAttribute('fill')) ?? '';
    if (fill === 'white') return 'outlined';
    if (fill.includes('layout-floor')) return 'free';
    if (/-out\)$/.test(fill)) return 'checkedOut';
    return 'filled';
  }

  doorCodeShade(edge: 'top' | 'bottom'): Locator {
    return this.page.getByTestId(`door-code-scroll-shade-${edge}`);
  }

  async goto(marketId: string, date?: string): Promise<void> {
    const path = marketScreenPath(marketId, 'attendance');
    await this.page.goto(date ? `${path}?date=${date}` : path);
  }

  row(vendorEmail: string): Locator {
    return this.page.locator(`[data-testid="attendance-row"][data-vendor="${vendorEmail}"]`);
  }

  status(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-row-status');
  }

  statusBy(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-row-status-by');
  }

  out(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-row-out');
  }

  outBy(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-row-out-by');
  }

  action(
    vendorEmail: string,
    which: 'check-in' | 'undo' | 'check-out' | 'undo-check-out',
  ): Locator {
    return this.row(vendorEmail).getByTestId(`attendance-${which}`);
  }

  table(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-row-table');
  }

  vendor(vendorEmail: string): Locator {
    return this.row(vendorEmail).getByTestId('attendance-vendor');
  }

  async show(which: 'all' | 'not-checked-in' | 'checked-in' | 'checked-out'): Promise<void> {
    await this.page.getByTestId(`attendance-show-${which}`).click();
  }

  async checkIn(vendorEmail: string): Promise<void> {
    await this.row(vendorEmail).getByTestId('attendance-check-in').click();
  }

  async undo(vendorEmail: string): Promise<void> {
    await this.row(vendorEmail).getByTestId('attendance-undo').click();
  }
}
