import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { FONTS } from '@/components/layout/exportLayoutPng';
import { headingSpaceFont } from '../../scripts/heading-space-font';
import {
  advanceUnits,
  faceMetrics,
  fontFaceRules,
  glyphCount,
  glyphsByCodePoint,
  mappedCodePoints,
  namesOf,
  outlineBytes,
  rangeAdmits,
  tablesOfWoff2,
  type FontFaceRule,
  type FontTables,
} from './helpers/fontFiles';

const FRONT_END = process.cwd();
const MAIN_CSS = readFileSync(join(FRONT_END, 'src/assets/main.css'), 'utf8');
const RULES = fontFaceRules(MAIN_CSS);
const FAMILIES = [...new Set(RULES.map((rule) => rule.family))];

const SPACE = 0x20;
const NO_BREAK_SPACE = 0xa0;
const A_LETTER = 0x41;
const HEADING_SPACE_EM = 0.278;
const HEADING_SPACE_URL = '/fonts/HeadingSpace.woff2';

const MERGE_ONE_UNEDITED_SHA256 =
  'deab4640a31d9a07d80fcc2c02c6f50be9c847dd8bcceaee3b4623c0e6816850';

function fileOf(rule: FontFaceRule): Buffer {
  return readFileSync(resolvePath(FRONT_END, 'public', `.${rule.url}`));
}

function tablesOf(rule: FontFaceRule): FontTables {
  return tablesOfWoff2(fileOf(rule));
}

function faceThatDraws(family: string, codePoint: number): FontFaceRule | undefined {
  return RULES.filter((rule) => rule.family === family)
    .reverse()
    .find(
      (rule) =>
        rangeAdmits(rule.unicodeRange, codePoint) &&
        mappedCodePoints(tablesOf(rule)).has(codePoint),
    );
}

function named(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

describe('every family draws its own space', () => {
  it.each(
    FAMILIES.flatMap((family) =>
      [SPACE, NO_BREAK_SPACE].map((codePoint) => ({ family, codePoint, name: named(codePoint) })),
    ),
  )('$family draws $name from a file the app ships', ({ family, codePoint, name }) => {
    expect(
      faceThatDraws(family, codePoint)?.url,
      `${family} has no face that maps ${name}, so a device's own font draws it`,
    ).toBeDefined();
  });

  it.each(FAMILIES)(
    '%s measures a line alike by the file of its letters and the file of its space',
    (family) => {
      const letters = faceThatDraws(family, A_LETTER);
      expect(letters).toBeDefined();
      for (const codePoint of [SPACE, NO_BREAK_SPACE]) {
        const space = faceThatDraws(family, codePoint);
        expect(space).toBeDefined();
        expect(faceMetrics(tablesOf(space!))).toEqual(faceMetrics(tablesOf(letters!)));
      }
    },
  );

  it('no face is resized or given a line box its file does not hold', () => {
    const descriptors = [...MAIN_CSS.matchAll(/@font-face\s*\{([^{}]*)\}/g)].flatMap(([, block]) =>
      [...block.matchAll(/([a-z-]+)\s*:/g)].map(([, name]) => name),
    );
    expect(descriptors).toContain('font-family');
    expect(
      descriptors.filter((name) => name === 'size-adjust' || name.endsWith('-override')),
    ).toEqual([]);
  });

  it.each([SPACE, NO_BREAK_SPACE].map((codePoint) => ({ codePoint, name: named(codePoint) })))(
    "a heading's $name is 0.278 em wide and draws nothing",
    ({ codePoint }) => {
      const space = faceThatDraws('Merge One', codePoint);
      expect(space?.url).toBe(HEADING_SPACE_URL);
      const tables = tablesOf(space!);
      const glyph = glyphsByCodePoint(tables).get(codePoint)!;
      expect(advanceUnits(tables, glyph) / faceMetrics(tables).unitsPerEm).toBe(HEADING_SPACE_EM);
      expect(outlineBytes(tables, glyph)).toBe(0);
    },
  );

  it("the file of a heading's space maps the two spaces and nothing else", () => {
    const tables = tablesOfWoff2(readFileSync(join(FRONT_END, 'public', `.${HEADING_SPACE_URL}`)));
    expect([...mappedCodePoints(tables)].sort((a, b) => a - b)).toEqual([SPACE, NO_BREAK_SPACE]);
    expect(glyphCount(tables)).toBe(2);
    expect(Object.keys(tables).sort()).toEqual(
      ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post'].sort(),
    );
  });

  it("the file of a heading's space goes by a name of the app's own", () => {
    const names = namesOf(
      tablesOfWoff2(readFileSync(join(FRONT_END, 'public', `.${HEADING_SPACE_URL}`))),
    );
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).toMatch(/^(Conventioner ?Heading ?Space|Regular|Version )/);
      expect(name).not.toMatch(/merge|outfit/i);
    }
  });

  it("the file of a heading's space is the one its script writes", () => {
    const shipped = readFileSync(join(FRONT_END, 'public', `.${HEADING_SPACE_URL}`));
    expect(tablesOfWoff2(headingSpaceFont())).toEqual(tablesOfWoff2(shipped));
  });

  it('ships the Merge One file unedited, with no glyph added to it', () => {
    const unedited = RULES.find(
      (rule) => rule.family === 'Merge One' && rule.unicodeRange === undefined,
    );
    expect(unedited).toBeDefined();
    expect(createHash('sha256').update(fileOf(unedited!)).digest('hex')).toBe(
      MERGE_ONE_UNEDITED_SHA256,
    );
  });

  it.each(FAMILIES)('the exported image embeds the faces of %s in the order declared', (family) => {
    const embedded: FontFaceRule[] = FONTS.filter((font) => font.family === family).map((font) => ({
      ...font,
    }));
    expect(embedded).toEqual(RULES.filter((rule) => rule.family === family));
  });

  it('the exported image embeds no family the page does not declare', () => {
    expect([...new Set(FONTS.map((font) => font.family))].sort()).toEqual([...FAMILIES].sort());
  });
});
