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

const THRESHOLDS: Array<[string, RegExp]> = [
  ['compares a market role', /[=!]==?\s*MarketRole\.\w+|MarketRole\.\w+\s*[=!]==?/],
  ['looks a role up in a list', /\[[^\]]*MarketRole\.\w+[^\]]*\]\s*\.includes\(/],
  ['ranks the roles', /Record<\s*MarketRole\s*,\s*number\s*>|\broleHierarchy\b|\bhasPermission\(/],
  ['reads the role this person holds', /\bmarket\w*(\.value)?\??\.(userRole|user_role)\b/i],
];

function thresholdsIn(source: string): string[] {
  return THRESHOLDS.filter(([, pattern]) => pattern.test(source)).map(([what]) => what);
}

describe('no screen compares a role', () => {
  const files = sourceFiles(SRC);

  it('reads the source it claims to', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('no source file decides a permission from a role', () => {
    const offenders = files
      .map((file) => relative(SRC, file))
      .flatMap((file) =>
        thresholdsIn(readFileSync(join(SRC, file), 'utf8')).map((what) => `${file}: ${what}`),
      );

    expect(offenders).toEqual([]);
  });

  it('would catch one that did, in each shape', () => {
    expect(thresholdsIn('if (props.market.userRole === MarketRole.Owner) {')).toEqual([
      'compares a market role',
      'reads the role this person holds',
    ]);
    expect(thresholdsIn('const ok = MarketRole.Admin !== role;')).toEqual([
      'compares a market role',
    ]);
    expect(thresholdsIn('[MarketRole.Owner, MarketRole.Admin].includes(role)')).toEqual([
      'looks a role up in a list',
    ]);
    expect(thresholdsIn('const rank: Record<MarketRole, number> = {};')).toEqual([
      'ranks the roles',
    ]);
    expect(thresholdsIn('return hasPermission(role, required);')).toEqual(['ranks the roles']);
    expect(thresholdsIn('const role = marketData.value?.userRole;')).toEqual([
      'reads the role this person holds',
    ]);
  });

  it('lets a role be named as the one given, and an organization role be read', () => {
    expect(thresholdsIn('const newUserRole = ref<MarketRole>(MarketRole.Editor);')).toEqual([]);
    expect(thresholdsIn('[MarketRole.Admin, MarketRole.Editor].filter(keep)')).toEqual([]);
    expect(thresholdsIn('const role = orgData.value?.userRole;')).toEqual([]);
  });
});
