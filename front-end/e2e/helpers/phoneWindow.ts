import type { Locator, Page } from '@playwright/test';
import { expect } from '../fixtures';
import { settle } from './settle';

export const PHONE_AND_DESK = [
  {
    name: 'on a phone',
    phone: true,
    use: {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    },
  },
  { name: 'at a desk', phone: false, use: { viewport: { width: 1440, height: 900 } } },
] as const;

export type PhoneOrDesk = (typeof PHONE_AND_DESK)[number];

export const widths = (page: Page) =>
  page.evaluate(() => ({
    layout: window.innerWidth,
    sideways: Math.max(
      0,
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    zoom: window.visualViewport?.scale ?? 1,
  }));

export function inTheWindow(size: {
  phone: boolean;
  use: { viewport: { width: number; height: number } };
}) {
  const { width, height } = size.use.viewport;
  return {
    async expectFits(page: Page, what: string): Promise<void> {
      expect(await widths(page), `${what} keeps the window's width`).toEqual({
        layout: width,
        sideways: 0,
        zoom: 1,
      });
    },

    async expectInside(locator: Locator, what: string): Promise<void> {
      await settle(locator.page());
      const box = await locator.boundingBox();
      expect(box, `${what} is drawn`).not.toBeNull();
      expect(box!.x, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
      expect(box!.y, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${what} ends inside the window`).toBeLessThanOrEqual(width);
      expect(box!.y + box!.height, `${what} ends inside the window`).toBeLessThanOrEqual(height);
    },

    press: (locator: Locator) => (size.phone ? locator.tap() : locator.click()),
  };
}
