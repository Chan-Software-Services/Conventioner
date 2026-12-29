import type { Locator } from '@playwright/test';

export class PersonChooser {
  readonly root: Locator;
  readonly field: Locator;
  readonly list: Locator;
  readonly options: Locator;
  readonly more: Locator;

  constructor(scope: { getByTestId(testid: string): Locator }, testid: string) {
    this.root = scope.getByTestId(testid);
    this.field = this.root.getByTestId(`${testid}-input`);
    this.list = this.root.getByTestId(`${testid}-list`);
    this.options = this.root.getByTestId(`${testid}-option`);
    this.more = this.root.getByTestId(`${testid}-more`);
  }

  option(email: string): Locator {
    return this.options.and(this.root.locator(`[data-value="${email}"]`));
  }

  async offered(): Promise<string[]> {
    const values = await this.options.evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-value') ?? ''),
    );
    return values.sort();
  }

  async choose(email: string): Promise<void> {
    await this.field.fill(email);
    await this.option(email).waitFor();
    await this.field.press('Enter');
    await this.list.waitFor({ state: 'detached' });
  }
}
