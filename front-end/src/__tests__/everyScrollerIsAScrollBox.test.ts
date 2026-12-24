import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { relative, resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse } from 'vue/compiler-sfc';
import { elementsOf, sourceFiles } from './helpers/componentSources';

/**
 * Every in-app scroller is a `ScrollBox`, and only the base stylesheet says anything of a bar (T217).
 *
 * A bar drawn over a dialog's list squared its corners and cut its buttons, and bars across the app
 * were drawn in several ways, each by someone who had not read the rule. So the rule is held from
 * the source, as `modalsHoldThePageInert.test.ts` holds its own: a rule that lets a box scroll, or
 * that speaks of a bar, may stand only in `ScrollBox` and `base.css`.
 *
 * What it does NOT see, so that the next reader does not assume otherwise:
 *
 * - A `:style` binding, or a style set from a script: only what is written as CSS, in a `<style>`,
 *   a `.css` file or a static `style` attribute. The layout sweep's `scroller-without-a-shade`
 *   measures what really scrolls in a browser, and sees those.
 */

// Resolved from the project root rather than `import.meta.url`, for the reason `contrast.test.ts`
// gives: vitest transforms this module, so its `import.meta.url` is not a file: URL.
const SRC = resolvePath(process.cwd(), 'src');

/** The one component that owns a scroller, and the stylesheet holding the one rule on bars. */
const OWNERS = ['components/ScrollBox.vue', 'assets/base.css'];

const LETS_IT_SCROLL = /\b(?:auto|scroll)\b/;

/** Whether a declaration lets its box scroll, or speaks of a bar. */
function speaksOfScrolling(prop: string, value: string): boolean {
  return (
    prop.startsWith('scrollbar-') ||
    (/^overflow(?:-[a-z]+)?$/.test(prop) && LETS_IT_SCROLL.test(value))
  );
}

function fromStylesheet(css: string): string[] {
  const found: string[] = [];
  postcss.parse(css).walkRules((rule) => {
    const drawsABar = rule.selector.includes('::-webkit-scrollbar');
    const scrolls = rule.nodes.some(
      (node) => node.type === 'decl' && speaksOfScrolling(node.prop, node.value),
    );
    if (drawsABar || scrolls) found.push(rule.selector);
  });
  return found;
}

/** The tag of each element whose static `style` attribute lets it scroll. */
function fromTemplate(source: string): string[] {
  return elementsOf(source)
    .filter((element) =>
      (element.props ?? []).some((prop) => {
        if (prop.name !== 'style' || !prop.value) return false;
        let found = false;
        postcss.parse(prop.value.content).walkDecls((decl) => {
          found ||= speaksOfScrolling(decl.prop, decl.value);
        });
        return found;
      }),
    )
    .map((element) => `<${element.tag}>`);
}

/** What in one source file lets a box scroll or speaks of a bar, as `<file> <selector>`. */
function scrollersIn(file: string, source: string): string[] {
  if (OWNERS.includes(file)) return [];
  if (file.endsWith('.css')) return fromStylesheet(source).map((found) => `${file} ${found}`);
  return [
    ...parse(source).descriptor.styles.flatMap((style) => fromStylesheet(style.content)),
    ...fromTemplate(source),
  ].map((found) => `${file} ${found}`);
}

const SCROLLER_SOURCES = ['.vue', '.css'];

function everyScroller(): string[] {
  return sourceFiles(SRC, SCROLLER_SOURCES).flatMap((file) =>
    scrollersIn(relative(SRC, file), readFileSync(file, 'utf-8')),
  );
}

describe('the guard itself', () => {
  it.each([
    ['overflow-y', '<style scoped>.list { overflow-y: auto; }</style>', '.list'],
    ['overflow-x', '<style>.strip { overflow-x: scroll; }</style>', '.strip'],
    ['either side of the shorthand', '<style>.box { overflow: hidden auto; }</style>', '.box'],
    ['a rule in a media query', '<style>@media print { .a b { overflow: auto; } }</style>', '.a b'],
    ['a bar hidden by hand', '<style>.strip { scrollbar-width: none; }</style>', '.strip'],
    ['a bar coloured by hand', '<style>.strip { scrollbar-color: red blue; }</style>', '.strip'],
    [
      'a bar drawn by hand',
      '<style>.b::-webkit-scrollbar { width: 8px; }</style>',
      '.b::-webkit-scrollbar',
    ],
    ['a style attribute', '<template><div style="overflow: auto"></div></template>', '<div>'],
    [
      'a style attribute deep in the template',
      '<template><p><b v-if="a"><i style="height: 1px; overflow-y: scroll"></i></b></p></template>',
      '<i>',
    ],
  ])('fires on %s', (_name, source, found) => {
    expect(scrollersIn('components/Fixture.vue', source)).toEqual([
      `components/Fixture.vue ${found}`,
    ]);
  });

  it('fires on a stylesheet', () => {
    expect(scrollersIn('assets/fixture.css', '.table { overflow-x: auto; }')).toEqual([
      'assets/fixture.css .table',
    ]);
  });

  it.each([
    ['a box that only clips', '<style>.box { overflow: hidden; }</style>'],
    ['a box in print', '<style>@media print { .box { overflow: visible; } }</style>'],
    ['an ellipsis', '<style>.name { text-overflow: ellipsis; }</style>'],
    ['a scroll margin', '<style>.field { scroll-margin: 8px; }</style>'],
    ['the words in a comment', '<style>/* overflow: auto; scrollbar-width: none; */</style>'],
    ['the words on screen', '<template><p>overflow: auto</p></template>'],
    ['a style attribute that only clips', '<template><p style="overflow: hidden"></p></template>'],
    ['a script', '<script setup>const overflow = "overflow: auto";</script>'],
  ])('is quiet on %s', (_name, source) => {
    expect(scrollersIn('components/Fixture.vue', source)).toEqual([]);
  });

  it('is quiet on what owns a scroller and on the one rule on bars', () => {
    expect(
      scrollersIn('components/ScrollBox.vue', '<style>.a { overflow: auto; }</style>'),
    ).toEqual([]);
    expect(scrollersIn('assets/base.css', '.a { scrollbar-width: none; }')).toEqual([]);
  });

  it('reads the files that hold the rule', () => {
    const files = sourceFiles(SRC, SCROLLER_SOURCES).map((file) => relative(SRC, file));
    expect(files).toEqual(expect.arrayContaining(OWNERS));
  });
});

describe('every in-app scroller is a ScrollBox', () => {
  it('has no scroller or rule on a bar outside ScrollBox and base.css', () => {
    expect(
      everyScroller(),
      'a box that scrolls is a ScrollBox, and the one rule on bars is in base.css ' +
        '(docs/design-system.md#the-primitive-layer)',
    ).toEqual([]);
  });
});
