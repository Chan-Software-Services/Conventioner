import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve as resolvePath, sep } from 'node:path';
import ts from 'typescript';
import { parse } from 'vue/compiler-sfc';

const SRC = resolvePath(process.cwd(), 'src');
const ICONS = join(SRC, 'components', 'icons');
const NOT_A_USE = [join(SRC, '__tests__'), ICONS, join(SRC, 'dev')];

function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(vue|ts|tsx)$/.test(file))
    .map((file) => join(SRC, file))
    .filter((file) => !NOT_A_USE.some((folder) => file.startsWith(folder + sep)));
}

function codeOf(file: string): string {
  const source = readFileSync(file, 'utf8');
  if (!file.endsWith('.vue')) return source;
  const { script, scriptSetup } = parse(source, { filename: file }).descriptor;
  return [script?.content, scriptSetup?.content].join('\n');
}

function importsOf(file: string): string[] {
  return ts
    .preProcessFile(codeOf(file))
    .importedFiles.map((imported) => imported.fileName)
    .flatMap((name) => {
      if (name.startsWith('@/')) return [join(SRC, name.slice(2))];
      if (name.startsWith('.')) return [resolvePath(dirname(file), name)];
      return [];
    });
}

describe('every icon', () => {
  it('is imported by a source file outside the tests, the icons and the dev library', () => {
    const icons = readdirSync(ICONS).filter((file) => /^Icon.*\.vue$/.test(file));
    const imported = new Set(sourceFiles().flatMap(importsOf));

    expect(icons).not.toEqual([]);
    expect(icons.filter((icon) => !imported.has(join(ICONS, icon)))).toEqual([]);
  });
});
