import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { sourceFiles } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');
const BASE_CSS = readFileSync(join(SRC, 'assets/base.css'), 'utf8');
const MAIN_CSS = readFileSync(join(SRC, 'assets/main.css'), 'utf8');
const GLOBAL_CSS = `${BASE_CSS}\n${MAIN_CSS}`;

const UI_FACE = 'Outfit';

function ruleBlocks(css: string, selector: string): string[] {
  const inList = new RegExp(`(^|,)\\s*${selector}\\s*(,|$)`);
  const blocks: string[] = [];
  for (const chunk of css.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
    const opens = chunk.lastIndexOf('{');
    if (opens === -1) continue;
    const preamble = chunk.slice(0, opens);
    const selectors = preamble
      .slice(preamble.lastIndexOf('{') + 1)
      .replace(/\s+/g, ' ')
      .trim();
    if (inList.test(selectors)) blocks.push(chunk.slice(opens + 1));
  }
  return blocks;
}

describe('the product has one UI typeface', () => {
  it('declares it on body', () => {
    const [body] = ruleBlocks(BASE_CSS, 'body');
    expect(body, 'base.css should declare a body rule').toBeDefined();

    const declared = body.match(/font-family:([^;]+);/);
    expect(declared, 'body should declare a font-family').not.toBeNull();

    expect(declared![1].trim()).toBe('var(--font-ui)');
    const token = BASE_CSS.match(/--font-ui:([^;]+);/);
    expect(token, 'base.css should declare --font-ui').not.toBeNull();

    const firstFamily = token![1]
      .split(',')[0]
      .trim()
      .replace(/^['"]|['"]$/g, '');
    expect(firstFamily).toBe(UI_FACE);
  });

  it('does not mention Inter anywhere in src', () => {
    const withoutComments = (source: string) =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    const offenders = sourceFiles(SRC, ['.css', '.vue', '.ts'])
      .filter((file) => !file.endsWith('everyControlRendersInOutfit.test.ts'))
      .filter((file) => /\bInter\b/.test(withoutComments(readFileSync(file, 'utf8'))))
      .map((file) => relative(SRC, file));

    expect(offenders).toEqual([]);
  });
});

describe('form controls inherit the page font', () => {
  it('has a global rule making them inherit', () => {
    const blocks = ruleBlocks(GLOBAL_CSS, 'button');
    expect(blocks.length, 'a global rule should target button').toBeGreaterThan(0);
    expect(blocks.some((b) => /\bfont:\s*inherit\b/.test(b))).toBe(true);
  });

  it('covers every control element, not just button', () => {
    for (const control of ['button', 'input', 'select', 'textarea']) {
      const blocks = ruleBlocks(GLOBAL_CSS, control);
      expect(blocks.length, `no global rule targets ${control}`).toBeGreaterThan(0);
      expect(
        blocks.some((b) => /\bfont:\s*inherit\b/.test(b)),
        `${control} does not inherit its font`,
      ).toBe(true);
    }
  });
});
