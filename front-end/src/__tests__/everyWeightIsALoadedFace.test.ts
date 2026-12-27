import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { sourceFiles } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');
const MAIN_CSS = readFileSync(join(SRC, 'assets/main.css'), 'utf8');
const BASE_CSS = readFileSync(join(SRC, 'assets/base.css'), 'utf8');

const ALLOWED_WEIGHTS = new Set([400, 600]);

function asNumber(weight: string): number | null {
  const named: Record<string, number> = { normal: 400, bold: 700 };
  const cleaned = weight.trim().toLowerCase();
  if (named[cleaned] !== undefined) return named[cleaned];
  return /^\d+$/.test(cleaned) ? Number(cleaned) : null;
}

function familyOf(declaration: string, base = BASE_CSS): string {
  const token = declaration.trim().match(/^var\((--font-[a-z-]+)\)$/)?.[1];
  const held = token && base.match(new RegExp(`${token}:\\s*([^;]+);`));
  return (held ? held[1] : declaration)
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

const BODY_FACE = familyOf('var(--font-ui)');

function declaredRanges(css: string): Map<string, [number, number][]> {
  const byFamily = new Map<string, [number, number][]>();
  for (const block of css.matchAll(/@font-face\s*\{([^{}]*)\}/g)) {
    const family = block[1].match(/font-family:\s*([^;]+);/);
    if (!family) continue;
    const name = familyOf(family[1]);

    const descriptor = block[1].match(/font-weight:\s*([^;]+);/);
    let range: [number, number] = [400, 400];
    if (descriptor) {
      const parts = descriptor[1].trim().split(/\s+/).map(asNumber);
      if (parts.length === 2 && parts[0] !== null && parts[1] !== null)
        range = [parts[0], parts[1]];
      else if (parts[0] !== null) range = [parts[0], parts[0]];
    }
    byFamily.set(name, [...(byFamily.get(name) ?? []), range]);
  }
  return byFamily;
}

function requestedWeights(): { weight: number; family: string; file: string }[] {
  const asked: { weight: number; family: string; file: string }[] = [];
  for (const file of sourceFiles(SRC, ['.css', '.vue'])) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const chunk of source.split('}')) {
      const opens = chunk.lastIndexOf('{');
      if (opens === -1) continue;
      if (/@font-face\s*$/.test(chunk.slice(0, opens).trim())) continue;

      const body = chunk.slice(opens + 1);
      const weightMatch = body.match(/font-weight:\s*([^;]+);/);
      if (!weightMatch) continue;
      const weight = asNumber(weightMatch[1]);
      if (weight === null) continue;

      const familyMatch = body.match(/font-family:\s*([^;]+);/);
      const declared = familyMatch ? familyOf(familyMatch[1]) : '';
      asked.push({
        weight,
        family: declared && declared !== 'inherit' ? declared : BODY_FACE,
        file: relative(SRC, file),
      });
    }
  }
  return asked;
}

describe('every weight the product asks for was actually loaded', () => {
  it('covers each requested weight with a declared face', () => {
    const byFamily = declaredRanges(MAIN_CSS);
    expect(byFamily.size, 'main.css should declare at least one @font-face').toBeGreaterThan(0);

    const covered = (family: string, weight: number) =>
      (byFamily.get(family) ?? []).some(([lo, hi]) => weight >= lo && weight <= hi);

    const synthesised = requestedWeights()
      .filter(({ family, weight }) => !covered(family, weight))
      .map(({ weight, family, file }) => `${file} asks ${family} for ${weight}`);

    expect([...new Set(synthesised)]).toEqual([]);
  });

  it('asks only for the weights the design language names', () => {
    const strays = requestedWeights()
      .filter(({ weight }) => !ALLOWED_WEIGHTS.has(weight))
      .map(({ weight, file }) => `${file} asks for ${weight}`);

    expect([...new Set(strays)]).toEqual([]);
  });

  it('reads a family a font token names as the first family the token holds', () => {
    const base = ":root { --font-display: 'Merge One', sans-serif; --font-ui: Outfit, serif; }";
    expect(familyOf('var(--font-display)', base)).toBe('Merge One');
    expect(familyOf('var(--font-ui)', base)).toBe('Outfit');
    expect(familyOf("'Merge One', sans-serif", base)).toBe('Merge One');
    expect(BODY_FACE).toBe('Outfit');
  });

  it('reports font-family: var(--font-display) at weight 600 as synthesised', () => {
    const byFamily = declaredRanges(MAIN_CSS);
    const family = familyOf('var(--font-display)');
    const covered = (byFamily.get(family) ?? []).some(([lo, hi]) => 600 >= lo && 600 <= hi);
    expect(family).toBe('Merge One');
    expect(covered).toBe(false);
  });
});
