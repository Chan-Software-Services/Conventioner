import type { Locator } from '@playwright/test';

export class ChoiceField {
  readonly root: Locator;
  readonly field: Locator;
  readonly list: Locator;
  readonly options: Locator;
  readonly more: Locator;
  readonly none: Locator;
  readonly chips: Locator;
  readonly chipRemoves: Locator;

  constructor(scope: { getByTestId(testid: string): Locator }, testid: string) {
    this.root = scope.getByTestId(testid);
    this.field = this.root.getByTestId(`${testid}-input`);
    this.list = this.root.getByTestId(`${testid}-list`);
    this.options = this.root.getByTestId(`${testid}-option`);
    this.more = this.root.getByTestId(`${testid}-more`);
    this.none = this.root.getByTestId(`${testid}-none`);
    this.chips = this.root.getByTestId(`${testid}-chip`);
    this.chipRemoves = this.root.getByTestId(`${testid}-chip-remove`);
  }

  async isSelect(): Promise<boolean> {
    return this.root.evaluate((element) => element.tagName === 'SELECT');
  }

  option(value: string): Locator {
    return this.options.and(this.root.locator(`[data-value=${JSON.stringify(value)}]`));
  }

  async choose(value: string, words: string = value): Promise<void> {
    if (await this.isSelect()) {
      await this.root.selectOption(value);
      return;
    }
    await this.field.fill(words);
    await this.option(value).click();
    await this.list.waitFor({ state: 'detached' });
  }

  async chooseLabelled(label: string): Promise<void> {
    if (await this.isSelect()) {
      await this.root.selectOption({ label });
      return;
    }
    await this.field.fill(label);
    await this.options.getByText(label, { exact: true }).click();
    await this.list.waitFor({ state: 'detached' });
  }

  async pick(value: string): Promise<void> {
    if (await this.isSelect()) {
      await this.root.selectOption(value);
      return;
    }
    await this.field.click();
    await this.option(value).click();
    await this.list.waitFor({ state: 'detached' });
  }
}
