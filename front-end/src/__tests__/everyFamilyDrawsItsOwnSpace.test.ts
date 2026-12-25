import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { FONTS } from '@/components/layout/exportLayoutPng';
import {
  fontFaceRules,
  lineMetrics,
  mappedCodePoints,
  percent,
  rangeAdmits,
  tablesOfWoff2,
  type FontFaceRule,
  type FontTables,
} from './helpers/fontFiles';

const FRONT_END = process.cwd();
const RULES = fontFaceRules(readFileSync(join(FRONT_END, 'src/assets/main.css'), 'utf8'));
const FAMILIES = [...new Set(RULES.map((rule) => rule.family))];

const SPACE = 0x20;
const NO_BREAK_SPACE = 0xa0;
const A_LETTER = 0x41;

const MERGE_ONE_AS_PUBLISHED_SHA256 =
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
    '%s keeps the line box of its letters where another file draws its space',
    (family) => {
      const letters = faceThatDraws(family, A_LETTER);
      expect(letters).toBeDefined();
      const kept = lineMetrics(tablesOf(letters!));
      for (const codePoint of [SPACE, NO_BREAK_SPACE]) {
        const space = faceThatDraws(family, codePoint);
        if (!space || space.url === letters!.url) continue;
        const scale = percent(space.sizeAdjust);
        expect(scale * percent(space.ascentOverride)).toBeCloseTo(kept.ascentEm, 3);
        expect(scale * percent(space.descentOverride)).toBeCloseTo(kept.descentEm, 3);
        expect(scale * percent(space.lineGapOverride)).toBeCloseTo(kept.lineGapEm, 3);
      }
    },
  );

  it('ships Merge One as it was published, with no glyph added to it', () => {
    const published = RULES.find(
      (rule) => rule.family === 'Merge One' && rule.unicodeRange === undefined,
    );
    expect(published).toBeDefined();
    expect(createHash('sha256').update(fileOf(published!)).digest('hex')).toBe(
      MERGE_ONE_AS_PUBLISHED_SHA256,
    );
  });

  it.each(FAMILIES)(
    '%s measures its lines by the face that draws its letters, the last declared to admit a space',
    (family) => {
      const firstAvailable = RULES.filter((rule) => rule.family === family)
        .reverse()
        .find((rule) => rangeAdmits(rule.unicodeRange, SPACE));
      expect(firstAvailable).toBeDefined();
      expect(firstAvailable).toEqual(faceThatDraws(family, A_LETTER));
    },
  );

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
