import { expect } from '@playwright/test';
import type { Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { hideDevToolsPanel } from './hideDevToolsPanel';

export async function withClassicBars(
  { playwright, baseURL }: Pick<PlaywrightWorkerArgs, 'playwright'> & { baseURL?: string },
  viewport: { width: number; height: number },
  drive: (page: Page) => Promise<void>,
): Promise<void> {
  const browser = await playwright.chromium.launch({
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
  try {
    const context = await browser.newContext({ baseURL: baseURL!, viewport });
    await hideDevToolsPanel(context);
    const page = await context.newPage();
    const drawn = await page.evaluate(() => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;width:100px;height:100px;overflow:scroll';
      document.documentElement.append(box);
      const bar = box.offsetWidth - box.clientWidth;
      box.remove();
      return bar;
    });
    expect(drawn, 'this browser draws classic bars').toBeGreaterThan(0);
    await drive(page);
  } finally {
    await browser.close();
  }
}

export function barWidth(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    return (el as HTMLElement).offsetWidth - el.clientWidth - borders;
  });
}

export function pageBarWidth(page: Page): Promise<number> {
  return page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
}

export function barsDrawn(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.body.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        if (el.tagName === 'TEXTAREA') return false;
        const style = getComputedStyle(el);
        if (!/auto|scroll/.test(style.overflowX + style.overflowY)) return false;
        const across =
          el.offsetWidth -
          el.clientWidth -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth);
        const down =
          el.offsetHeight -
          el.clientHeight -
          parseFloat(style.borderTopWidth) -
          parseFloat(style.borderBottomWidth);
        return across > 0.5 || down > 0.5;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`),
  );
}
