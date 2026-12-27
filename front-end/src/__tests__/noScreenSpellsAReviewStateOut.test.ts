import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';

const SRC = resolvePath(process.cwd(), 'src');
const LEFT_OUT = ['assets/types/datatypes.ts', 'utils/verdicts.ts'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) ? [path] : [];
  });
}

const SPELLINGS: Array<[string, RegExp]> = [
  ['names the old spelling of open', /ApplicationStatus\.UnderReview\b|['"`]under_review['"`]/],
  [
    'declares a list of statuses for a state',
    /\b(const|let|var)\s+(AWAITING|UNDECIDED|VERDICTS)\b/,
  ],
];

function spellingsIn(source: string): string[] {
  return SPELLINGS.filter(([, pattern]) => pattern.test(source)).map(([what]) => what);
}

describe('no screen spells a review state out', () => {
  const files = sourceFiles(SRC)
    .map((file) => relative(SRC, file))
    .filter((file) => !LEFT_OUT.includes(file));

  it('reads the source it claims to', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain('utils/reviewQueue.ts');
    expect(files).toContain('components/application/ApplicationMonitor.vue');
  });

  it('no source file works a state out from the status', () => {
    const offenders = files.flatMap((file) =>
      spellingsIn(readFileSync(join(SRC, file), 'utf8')).map((what) => `${file}: ${what}`),
    );

    expect(offenders).toEqual([]);
  });

  it('would catch one that did, in each shape', () => {
    expect(spellingsIn('if (a.status === ApplicationStatus.UnderReview) {')).toEqual([
      'names the old spelling of open',
    ]);
    expect(spellingsIn("const open = ['open', 'under_review'];")).toEqual([
      'names the old spelling of open',
    ]);
    expect(spellingsIn('const AWAITING: readonly string[] = [ApplicationStatus.Open];')).toEqual([
      'declares a list of statuses for a state',
    ]);
    expect(spellingsIn('const UNDECIDED = [];')).toEqual([
      'declares a list of statuses for a state',
    ]);
    expect(spellingsIn('let VERDICTS = [];')).toEqual(['declares a list of statuses for a state']);
    expect(spellingsIn("if (a.review.state === 'open') {")).toEqual([]);
  });
});
