import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const PRIMETEK = /^(primevue|primeicons|@primevue\/|@primeuix\/)/;

describe('the front end depends on no PrimeTek package', () => {
  it('package.json declares none', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(declared.filter((name) => PRIMETEK.test(name))).toEqual([]);
  });

  it('the lockfile installs none', () => {
    const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
    const installed = Object.keys(lock.packages).map((path) =>
      path.replace(/^.*node_modules\//, ''),
    );
    expect(installed.filter((name) => PRIMETEK.test(name))).toEqual([]);
  });
});
