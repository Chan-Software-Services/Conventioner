import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { relative, resolve as resolvePath } from 'node:path';
import { vueFiles } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');

function coversTheViewport(block: string): boolean {
  if (!/position:\s*fixed/.test(block)) return false;
  if (/\binset:\s*0\b/.test(block)) return true;
  const sides = (...names: string[]) =>
    names.every((n) => new RegExp(`\\b${n}:\\s*0\\b`).test(block));
  if (sides('top', 'right', 'bottom', 'left')) return true;
  return sides('top', 'left') && /\bwidth:\s*100%/.test(block) && /\bheight:\s*100%/.test(block);
}

function fullViewportCovers(): { file: string; selectors: string[]; wired: boolean }[] {
  return vueFiles(SRC)
    .map((file) => {
      const source = readFileSync(file, 'utf-8');
      const selectors: string[] = [];
      for (const match of source.matchAll(/\{[^{}]*\}/g)) {
        if (!coversTheViewport(match[0])) continue;
        const before = source.slice(0, match.index).trimEnd().split('\n');
        selectors.push(before[before.length - 1].trim());
      }
      return {
        file: relative(SRC, file),
        selectors,
        wired: /use(InertBehind|ModalRoot)\s*\(/.test(source),
      };
    })
    .filter((entry) => entry.selectors.length > 0);
}

describe('every modal holds the page inert', () => {
  it('finds the covers, so the rule below is not passing on an empty list', () => {
    expect(fullViewportCovers().length).toBeGreaterThanOrEqual(4);
  });

  it('includes the dialog shell, which paints the cover for every dialog built on it', () => {
    const shell = fullViewportCovers().find((entry) => entry.file.endsWith('AppDialog.vue'));
    expect(shell, 'AppDialog no longer paints a full-viewport cover').toBeDefined();
    expect(shell!.wired, 'AppDialog paints a cover without holding the page inert').toBe(true);
  });

  it('has no full-viewport cover that leaves the page behind it reachable', () => {
    const unwired = fullViewportCovers()
      .filter((entry) => !entry.wired)
      .map((entry) => `${entry.file} (${entry.selectors.join(', ')})`);

    expect(
      unwired,
      'a component painting a full-viewport cover is a modal, and a modal calls useInertBehind: ' +
        'a scrim stops the mouse but leaves every control behind it in the tab order',
    ).toEqual([]);
  });
});
