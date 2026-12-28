import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openEntry } from './helpers/componentLibrary';

const SIZES = [
  { name: 'a desk', width: 1280, height: 800 },
  { name: 'a phone', width: 390, height: 844 },
];

async function walkTheButtons(
  page: Page,
): Promise<{ moved: string[]; read: number; lastStops: string[] }> {
  const moved: string[] = [];
  const lastStops: string[] = [];
  let read = 0;
  const seen = new Set<string>();
  for (let press = 0; press < 150; press++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const label = el
        ? `${el.tagName.toLowerCase()} ${el.getAttribute('data-testid') ?? 'none'} "${(el.textContent ?? '').trim().slice(0, 40)}"`
        : 'none';
      if (!el || !el.matches("button, .btn, [role='button'], .add-row"))
        return { label, button: null };
      el.dataset.walked ??= String(Math.random());
      const boxes = () => {
        for (const animation of document.getAnimations()) animation.finish();
        const held: string[] = [];
        for (
          let node: Element | null = el, up = 0;
          node && up < 5;
          node = node.parentElement, up++
        ) {
          const { x, y, width, height } = node.getBoundingClientRect();
          held.push([x, y, width, height].map((v) => v.toFixed(1)).join(' '));
        }
        return held;
      };
      const focused = boxes();
      el.blur();
      return {
        label,
        button: { id: el.dataset.walked, name: el.innerText.trim(), focused, atRest: boxes() },
      };
    });
    lastStops.push(stop.label);
    lastStops.splice(0, lastStops.length - 5);
    if (!stop.button) continue;
    if (seen.has(stop.button.id)) break;
    seen.add(stop.button.id);
    read++;
    if (stop.button.focused.join() !== stop.button.atRest.join()) {
      moved.push(
        `${stop.button.name}: at rest ${stop.button.atRest} -> focused ${stop.button.focused}`,
      );
    }
  }
  return { moved, read, lastStops };
}

for (const size of SIZES) {
  test(`on ${size.name}, focus moves no button in the library's primitives`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await openEntry(page, 'primitives');
    await expect(
      page.getByTestId('library-entry-primitives').getByRole('button').first(),
    ).toBeVisible();
    const { moved, read, lastStops } = await walkTheButtons(page);
    expect(moved).toEqual([]);
    expect(read, `last stops: ${lastStops.join(' | ')}`).toBeGreaterThan(5);
  });

  test(`on ${size.name}, focus moves no button or card on Markets`, async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/markets');
    await expect(page.getByTestId('market-card').first().getByRole('button').first()).toBeVisible();
    const { moved, read, lastStops } = await walkTheButtons(page);
    expect(moved).toEqual([]);
    expect(read, `last stops: ${lastStops.join(' | ')}`).toBeGreaterThan(3);
  });
}
