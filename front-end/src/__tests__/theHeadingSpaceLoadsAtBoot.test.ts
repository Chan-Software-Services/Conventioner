// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadTheHeadingSpace } from '@/utils/headingSpace';
import { fontFaceRules, rangeAdmits } from './helpers/fontFiles';

const SPACE = 0x20;

function withFonts(fonts: unknown): void {
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
}

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts');
  vi.restoreAllMocks();
});

describe('the heading space loads at boot', () => {
  it('asks for the heading family with a space as its text', async () => {
    const load = vi.fn().mockResolvedValue([]);
    withFonts({ load });
    await loadTheHeadingSpace();
    expect(load).toHaveBeenCalledTimes(1);
    const [font, text] = load.mock.calls[0];
    expect(text).toBe(' ');
    const family = String(font).match(/'([^']+)'$/)?.[1];
    const css = readFileSync(join(process.cwd(), 'src/assets/main.css'), 'utf8');
    const spaceFaces = fontFaceRules(css).filter(
      (rule) => rule.unicodeRange !== undefined && rangeAdmits(rule.unicodeRange, SPACE),
    );
    expect(spaceFaces.map((rule) => rule.family)).toEqual([family]);
    expect(String(font)).toMatch(new RegExp(`^${spaceFaces[0].weight} \\d+px `));
  });

  it('does nothing where the document keeps no fonts', async () => {
    withFonts(undefined);
    await expect(loadTheHeadingSpace()).resolves.toBeUndefined();
  });

  it('carries on when the face does not load', async () => {
    withFonts({ load: vi.fn().mockRejectedValue(new Error('the font file answered 404')) });
    await expect(loadTheHeadingSpace()).resolves.toBeUndefined();
  });

  it('is called once as the app boots', () => {
    const main = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
    expect(main.match(/loadTheHeadingSpace\(\)/g)).toHaveLength(1);
  });
});
