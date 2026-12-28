import type { Locator } from '@playwright/test';

export async function rowLayout(row: Locator): Promise<'one line' | 'stacked' | 'neither'> {
  return row.evaluate((element) => {
    const testid = element.getAttribute('data-testid');
    const part = (name: string) =>
      element.querySelector(`[data-testid="${testid}-${name}"]`)!.getBoundingClientRect();
    const [label, bar, count] = [part('label'), part('bar'), part('count')];
    const middle = (box: DOMRect) => box.top + box.height / 2;
    const beside = (box: DOMRect, other: DOMRect) =>
      middle(box) >= other.top && middle(box) <= other.bottom;
    if (
      label.right <= bar.left &&
      bar.right <= count.left &&
      beside(bar, label) &&
      beside(count, label)
    ) {
      return 'one line';
    }
    if (bar.top >= Math.max(label.bottom, count.bottom) - 0.5) return 'stacked';
    return 'neither';
  });
}
