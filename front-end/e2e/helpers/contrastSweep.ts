import type { Page } from '@playwright/test';

export const AA_NORMAL = 4.5;
export const AA_LARGE = 3;

export interface Failure {
  text: string;
  ratio: number;
  needs: number;
  color: string;
  ground: string;
}

export interface Sweep {
  failures: Failure[];
  checked: number;
}

export async function sweep(page: Page): Promise<Sweep> {
  return page.evaluate(
    ({ normal, large }) => {
      const lin = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      const luminance = ([r, g, b]: number[]) =>
        0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const parse = (value: string) => {
        const parts = value
          .match(/[\d.]+/g)
          ?.slice(0, 4)
          .map(Number);
        if (!parts) return null;
        if (!value.startsWith('color(srgb')) return parts;
        return parts.map((part, i) => (i < 3 ? part * 255 : part));
      };
      const over = (fg: number[], bg: number[]) => {
        const alpha = fg[3] === undefined ? 1 : fg[3];
        return [0, 1, 2].map((i) => alpha * fg[i] + (1 - alpha) * bg[i]);
      };
      const backgroundOf = (el: Element): number[] | null => {
        const style = getComputedStyle(el);
        const colour = parse(style.backgroundColor);
        if (colour && (colour[3] === undefined || colour[3] > 0)) return colour;

        const image = style.backgroundImage;
        if (image && image !== 'none') {
          const stop = image.match(/rgba?\([^)]*\)/);
          if (stop) return parse(stop[0]);
        }
        return null;
      };

      const groundOf = (el: Element) => {
        const stack: number[][] = [];
        for (let cur: Element | null = el; cur; cur = cur.parentElement) {
          const colour = backgroundOf(cur);
          if (colour) stack.push(colour);
        }
        let ground = [255, 255, 255];
        for (let i = stack.length - 1; i >= 0; i--) ground = over(stack[i], ground);
        return ground;
      };
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = luminance(a) > luminance(b) ? [a, b] : [b, a];
        return (luminance(hi) + 0.05) / (luminance(lo) + 0.05);
      };

      const found: Failure[] = [];
      const seen = new Set<string>();
      let checked = 0;
      document.querySelectorAll('*').forEach((el) => {
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent ?? '')
          .join(' ')
          .trim();
        if (!own) return;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || +style.opacity === 0)
          return;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;

        let shown = 1;
        for (let cur: Element | null = el; cur; cur = cur.parentElement) {
          shown *= +getComputedStyle(cur).opacity;
        }
        if (shown === 0) return;
        const colour = parse(style.color);
        if (!colour) return;
        const fg = [...colour.slice(0, 3), (colour[3] ?? 1) * shown];
        checked++;
        const ground = groundOf(el);
        const value = ratio(over(fg, ground), ground);

        const size = parseFloat(style.fontSize);
        const isLarge = size >= 24 || (size >= 18.66 && parseInt(style.fontWeight, 10) >= 700);
        const needs = isLarge ? large : normal;
        if (value >= needs - 0.005) return;

        const key = own.slice(0, 30) + style.color + ground.join();
        if (seen.has(key)) return;
        seen.add(key);
        found.push({
          text: own.slice(0, 40),
          ratio: Math.round(value * 100) / 100,
          needs,
          color: style.color,
          ground: `rgb(${ground.map(Math.round).join(',')})`,
        });
      });
      return { failures: found.sort((a, b) => a.ratio - b.ratio), checked };
    },
    { normal: AA_NORMAL, large: AA_LARGE },
  );
}

export async function disabledWithoutLine(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ownDrawing = new Set(['checkbox', 'radio', 'range', 'file', 'color', 'hidden']);
    const transparent = (value: string) => {
      const parts = value.match(/[\d.]+/g)?.map(Number);
      return !parts || (parts.length > 3 && parts[3] === 0);
    };
    const found: string[] = [];
    document
      .querySelectorAll<HTMLElement>(
        'button:disabled, input:disabled, select:disabled, textarea:disabled',
      )
      .forEach((el) => {
        if (el instanceof HTMLInputElement && ownDrawing.has(el.type)) return;
        if (el.closest('fieldset:disabled')) return;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden') return;
        if (transparent(style.backgroundColor)) return;
        const drawn = ['top', 'right', 'bottom', 'left'].every(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) >= 1 &&
            style.getPropertyValue(`border-${side}-style`) !== 'none' &&
            !transparent(style.getPropertyValue(`border-${side}-color`)),
        );
        if (drawn) return;
        const words = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const name = el.getAttribute('aria-label') ?? el.getAttribute('data-testid') ?? '';
        found.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${words || name}"`);
      });
    return found;
  });
}
