import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';

const SRC = resolvePath(process.cwd(), 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) ? [path] : [];
  });
}

const STORED_MARKET = /localStorage\s*\.\s*(get|set|remove)Item\(\s*['"`]market['"`]/;

describe('no market in the browser', () => {
  const files = sourceFiles(SRC);

  it('reads the source it claims to', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('no source file reads, writes or removes the stored market', () => {
    const offenders = files
      .filter((file) => STORED_MARKET.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file));

    expect(offenders).toEqual([]);
  });

  it('would catch one that did', () => {
    expect(STORED_MARKET.test(`localStorage.setItem('market', JSON.stringify(m))`)).toBe(true);
    expect(STORED_MARKET.test(`localStorage.getItem("market")`)).toBe(true);
    expect(STORED_MARKET.test(`localStorage.getItem('lastMarketId')`)).toBe(false);
  });
});
