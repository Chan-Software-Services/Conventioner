import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse as parseSfc } from 'vue/compiler-sfc';

const DRAWER = join(resolvePath(process.cwd(), 'src'), 'components/VendorDrawer.vue');

function panelHeights(): string[] {
  const { descriptor } = parseSfc(readFileSync(DRAWER, 'utf8'));
  const heights: string[] = [];
  for (const style of descriptor.styles) {
    postcss.parse(style.content).walkRules((rule) => {
      if (rule.parent?.type !== 'root' || !rule.selectors.includes('.detail-panel')) return;
      rule.walkDecls('height', (decl) => {
        heights.push(decl.value);
      });
    });
  }
  return heights;
}

describe("the vendor drawer's panel", () => {
  it('is the height of the window a phone shows, after a fallback for a browser with no dvh', () => {
    expect(panelHeights()).toEqual(['100vh', '100dvh']);
  });
});
