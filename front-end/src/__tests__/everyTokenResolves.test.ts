import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { sourceFiles } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');
const GLOBAL_CSS = ['assets/base.css', 'assets/main.css']
  .map((file) => readFileSync(join(SRC, file), 'utf8'))
  .join('\n');

const LOCALLY_DEFINED = new Set([
  '--priority-columns',
  '--section-columns',
  '--tier-columns',
  '--history-field-width',
  '--code-spacing',
  '--scroll-box-shade',
  '--row-inset',
  '--tail-x',
  '--public-map-card-reach',
  '--address-min',
]);

function definedProperties(css: string): Set<string> {
  return new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
}

interface Reference {
  name: string;
  file: string;
  hasFallback: boolean;
}

function references(): Reference[] {
  const found: Reference[] = [];
  for (const file of sourceFiles(SRC, ['.css', '.vue'])) {
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of source.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*(,)?/g)) {
      found.push({ name: match[1], file: relative(SRC, file), hasFallback: Boolean(match[2]) });
    }
  }
  return found;
}

describe('every custom property a rule reads is a property something defines', () => {
  it('resolves every reference', () => {
    const defined = definedProperties(GLOBAL_CSS);
    const dangling = references()
      .filter((r) => !defined.has(r.name) && !LOCALLY_DEFINED.has(r.name))
      .map((r) => `${r.file} reads ${r.name}`);

    expect([...new Set(dangling)].sort()).toEqual([]);
  });

  it('carries no fallbacks', () => {
    const withFallback = references()
      .filter((r) => r.hasFallback)
      .map((r) => `${r.file} falls back on ${r.name}`);

    expect([...new Set(withFallback)].sort()).toEqual([]);
  });
});

describe('the scale exists as tokens', () => {
  const SCALE = [
    '--text-xs',
    '--text-sm',
    '--text-md',
    '--text-lg',
    '--text-xl',
    '--text-2xl',
    '--space-1',
    '--space-2',
    '--space-3',
    '--space-4',
    '--space-6',
    '--space-8',
    '--space-12',
    '--space-hairline',
    '--radius-control',
    '--radius-card',
    '--radius-pill',
    '--radius-sheet',
    '--radius-bubble',
    '--shadow-card',
    '--shadow-float',
  ];

  it('defines every step the design language names', () => {
    const defined = definedProperties(GLOBAL_CSS);
    expect(SCALE.filter((token) => !defined.has(token))).toEqual([]);
  });
});
