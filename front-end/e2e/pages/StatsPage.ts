import { marketScreenPath } from '../helpers/marketScreens';
import type { Locator, Page } from '@playwright/test';

export class StatsPage {
  readonly page: Page;
  readonly strip: Locator;
  readonly total: Locator;
  readonly none: Locator;
  readonly counting: Locator;
  readonly error: Locator;
  readonly overTime: Locator;
  readonly overTimePlot: Locator;
  readonly overTimeColumns: Locator;
  readonly overTimeAxis: Locator;
  readonly overTimeMost: Locator;
  readonly overTimeNumbers: Locator;
  readonly overTimeRows: Locator;
  readonly statusBar: Locator;
  readonly statusBarParts: Locator;
  readonly room: Locator;
  readonly fill: Locator;
  readonly fillCard: Locator;
  readonly fillScroller: Locator;
  readonly money: Locator;
  readonly moneyBar: Locator;
  readonly checkIn: Locator;
  readonly checkInRows: Locator;
  readonly answers: Locator;
  readonly questions: Locator;
  readonly amongCount: Locator;

  constructor(page: Page) {
    this.page = page;
    this.strip = page.getByTestId('stats-headlines');
    this.total = page.getByTestId('stats-applicants-total');
    this.none = page.getByTestId('stats-applicants-none');
    this.counting = page.getByTestId('stats-counting');
    this.error = page.getByTestId('stats-error');
    this.overTime = page.getByTestId('stats-over-time');
    this.overTimePlot = page.getByTestId('stats-over-time-plot');
    this.overTimeColumns = page.getByTestId('stats-over-time-column');
    this.overTimeAxis = page.getByTestId('stats-over-time-axis');
    this.overTimeMost = page.getByTestId('stats-over-time-most');
    this.overTimeNumbers = page.getByTestId('stats-over-time-numbers');
    this.overTimeRows = page.getByTestId('stats-over-time-row');
    this.statusBar = page.getByTestId('stats-status-bar');
    this.statusBarParts = page.getByTestId('stats-status-bar-part');
    this.room = page.getByTestId('stats-room');
    this.fill = page.getByTestId('stats-fill');
    this.fillCard = page.getByTestId('stats-fill-card');
    this.fillScroller = page.getByTestId('stats-fill-scroller');
    this.money = page.getByTestId('stats-money');
    this.moneyBar = page.getByTestId('stats-money-bar-bar');
    this.checkIn = page.getByTestId('stats-check-in');
    this.checkInRows = page.getByTestId('stats-check-in-row');
    this.answers = page.getByTestId('stats-answers');
    this.questions = page.getByTestId('stats-question');
    this.amongCount = page.getByTestId('stats-among-count');
  }

  async goto(marketId: string): Promise<void> {
    await this.page.goto(marketScreenPath(marketId, 'stats'));
  }

  headline(id: string): Locator {
    return this.page.getByTestId(`stats-headline-${id}`);
  }

  headlineFigure(id: string): Locator {
    return this.headline(id).getByTestId('stats-headline-figure');
  }

  status(filter: string): Locator {
    return this.page.locator(`[data-testid="stats-status"][data-value="${filter}"]`);
  }

  statusCount(filter: string): Locator {
    return this.status(filter).getByTestId('stats-status-count');
  }

  roomCard(id: 'days' | 'tiers'): Locator {
    return this.page.getByTestId(`stats-room-${id}`);
  }

  roomRows(id: 'days' | 'tiers'): Locator {
    return this.roomCard(id).getByTestId('stats-room-row');
  }

  async fillCells(section: string): Promise<[string, string][]> {
    const row =
      section === 'total'
        ? this.fill.getByTestId('stats-fill-total')
        : this.fill.locator(`[data-testid="stats-fill-row"][data-key="${section}"]`);
    return row
      .locator('td')
      .evaluateAll((cells) =>
        cells.map((cell) => [
          cell.querySelector('[data-testid="stats-fill-figures"]')?.textContent?.trim() ?? '',
          cell.getAttribute('data-step') ?? '',
        ]),
      ) as Promise<[string, string][]>;
  }

  moneyFigure(id: 'owed' | 'paid' | 'stillOwed'): Locator {
    return this.money.getByTestId(`stats-money-${id}`);
  }

  checkInRow(date: string): Locator {
    return this.page.locator(`[data-testid="stats-check-in-row"][data-key="${date}"]`);
  }

  among(group: 'all' | 'approved' | 'assigned'): Locator {
    return this.page.getByTestId(`stats-among-${group}`);
  }

  question(key: string): Locator {
    return this.page.locator(`[data-testid="stats-question"][data-key="${key}"]`);
  }

  answerRows(key: string): Locator {
    return this.question(key).getByTestId('stats-answer');
  }

  answerCount(key: string, answer: string): Locator {
    const value = answer === 'other' || answer === 'none' ? answer : `option:${answer}`;
    return this.question(key)
      .locator(`[data-testid="stats-answer"][data-value="${value}"]`)
      .getByTestId('stats-answer-count');
  }
}
