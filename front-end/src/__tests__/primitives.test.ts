import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse as parseSfc } from 'vue/compiler-sfc';
import { elementsOf, vueFiles, type TemplateNode } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');
const PRIMITIVES = postcss.parse(readFileSync(join(SRC, 'assets/primitives.css'), 'utf8'));
const BASE = postcss.parse(readFileSync(join(SRC, 'assets/base.css'), 'utf8'));
const MAIN = postcss.parse(readFileSync(join(SRC, 'assets/main.css'), 'utf8'));

function rulesWith(container: postcss.Container, selector: string): postcss.Rule[] {
  const found: postcss.Rule[] = [];
  container.walkRules((rule) => {
    if (rule.selectors.includes(selector)) found.push(rule);
  });
  return found;
}

function ownValue(rule: postcss.Rule, property: string): string | null {
  let value: string | null = null;
  for (const node of rule.nodes) {
    if (node.type === 'decl' && node.prop === property) value = node.value;
  }
  return value;
}

function declaration(
  container: postcss.Container | null,
  selector: string,
  property: string,
): string | null {
  if (!container) return null;
  for (const rule of rulesWith(container, selector)) {
    const value = ownValue(rule, property);
    if (value !== null) return value;
  }
  return null;
}

function phoneOverride(root: postcss.Root): postcss.AtRule | null {
  for (const rule of rulesWith(root, ':root')) {
    const parent = rule.parent;
    if (parent?.type === 'atrule' && (parent as postcss.AtRule).name === 'media') {
      if (ownValue(rule, '--control-height') !== null) return parent as postcss.AtRule;
    }
  }
  return null;
}

describe('the primitives exist and own what tokens cannot', () => {
  it('gives a control one standard height and one compact height, and no third', () => {
    expect(declaration(PRIMITIVES, '.btn', 'height')).toBe('var(--control-height)');
    expect(declaration(PRIMITIVES, '.field', 'height')).toBe('var(--control-height)');
    expect(declaration(PRIMITIVES, '.add-row', 'height')).toBe('var(--control-height)');
    expect(declaration(PRIMITIVES, '.btn--compact', 'height')).toBe(
      'var(--control-height-compact)',
    );
    expect(declaration(PRIMITIVES, '.field--compact', 'height')).toBe(
      'var(--control-height-compact)',
    );
    expect(declaration(PRIMITIVES, '.field--compact', 'font-size')).toBeNull();
    const heights = new Set<string>();
    PRIMITIVES.walkDecls(/height$/, (decl) => {
      if ((decl.parent as postcss.Rule).selector.endsWith('> svg')) return;
      const pixels = decl.value.match(/^(\d+)px$/);
      if (pixels) heights.add(pixels[1]);
    });
    expect([...heights]).toEqual(['72']);
  });

  it('sets the control heights at 36px and 28px, and at 44px on a phone', () => {
    expect(declaration(BASE, ':root', '--control-height')).toBe('36px');
    expect(declaration(BASE, ':root', '--control-height-compact')).toBe('28px');
    expect(declaration(BASE, ':root', '--target-min')).toBe('24px');

    const phone = phoneOverride(BASE);
    expect(declaration(phone, ':root', '--control-height')).toBe('44px');
    expect(declaration(phone, ':root', '--control-height-compact')).toBe('44px');
    expect(declaration(phone, ':root', '--target-min')).toBe('44px');
  });

  it('sizes and spaces itself from the scale, never from a literal', () => {
    const offenders = [
      ['.btn', 'padding'],
      ['.btn', 'border-radius'],
      ['.btn', 'font-size'],
      ['.field', 'padding'],
      ['.field', 'border-radius'],
      ['.field', 'font-size'],
      ['.chip', 'border-radius'],
      ['.chip', 'font-size'],
      ['.chip--small', 'padding'],
      ['.chip--small', 'border-radius'],
      ['.data-table', 'font-size'],
      ['.data-table :is(th, td)', 'padding'],
      ['.data-table thead th', 'font-size'],
      ['.data-table-scroll', 'border-radius'],
      ['.add-row', 'padding'],
      ['.add-row', 'border-radius'],
      ['.add-row', 'font-size'],
      ['.add-row', 'gap'],
      ['.quiet-sign', 'border-radius'],
      ['.link-button--small', 'font-size'],
      ['.menu-row', 'padding'],
      ['.menu-row', 'font-size'],
      ['.menu-row', 'gap'],
      ['.tab', 'padding'],
      ['.tab', 'font-size'],
    ].filter(
      ([selector, property]) => !declaration(PRIMITIVES, selector, property)?.includes('var(--'),
    );

    expect(offenders).toEqual([]);
  });

  it('has exactly three button intents', () => {
    const intents = PRIMITIVES.nodes
      .flatMap((node) => (node.type === 'rule' ? node.selectors : []))
      .filter((selector) => /^\.btn--[a-z]+$/.test(selector))
      .map((selector) => selector.slice('.btn--'.length));
    expect(intents.sort()).toEqual(['compact', 'destructive', 'primary', 'secondary', 'sign']);
  });

  it("draws a row's destructive action exactly as the secondary button", () => {
    const quiet = '.btn--secondary.btn--destructive';
    for (const property of ['background', 'color', 'border-color']) {
      expect(declaration(PRIMITIVES, quiet, property), property).toBe(
        declaration(PRIMITIVES, '.btn--secondary', property),
      );
      expect(declaration(PRIMITIVES, quiet, property), property).not.toBeNull();
    }
    expect(declaration(PRIMITIVES, quiet, 'font-weight')).toBe('400');
    expect(declaration(PRIMITIVES, quiet, '--focus-border')).toBe(
      declaration(BASE, ':root', '--focus-border'),
    );
    const unheld = ":not(:disabled, [aria-disabled='true'])";
    for (const state of [`:hover${unheld}`, `:active${unheld}`]) {
      expect(declaration(PRIMITIVES, `${quiet}${state}`, 'background'), state).toBe(
        declaration(PRIMITIVES, `.btn--secondary${state}`, 'background'),
      );
    }
  });

  it('fills the destructive button with the grey, in white words', () => {
    expect(declaration(PRIMITIVES, '.btn--destructive', 'background')).toBe('var(--mm-grey)');
    expect(declaration(PRIMITIVES, '.btn--destructive', 'color')).toBe('white');
  });

  it('draws the main button from the brand alone', () => {
    const drawn: Array<[string, string]> = [
      ['background', 'var(--brand-fill)'],
      ['color', 'var(--brand-ink)'],
      ['border-color', 'var(--brand-edge)'],
      ['--focus-border', 'var(--brand-focus)'],
    ];
    for (const [property, value] of drawn) {
      expect(declaration(PRIMITIVES, '.btn--primary', property), property).toBe(value);
    }
  });

  const ON = ".btn[aria-pressed='true']";

  it('marks a toggle that is on with the beige ground, the grey edge and black bold words', () => {
    expect(declaration(PRIMITIVES, ON, 'background')).toBe('var(--on-fill)');
    expect(declaration(PRIMITIVES, ON, 'border-color')).toBe('var(--mark)');
    expect(declaration(PRIMITIVES, ON, 'color')).toBe('var(--mm-black)');
    expect(declaration(PRIMITIVES, ON, 'font-weight')).toBe('600');
  });

  it('keeps the grey edge and the bold words on a disabled toggle that is on', () => {
    const [off] = rulesWith(PRIMITIVES, '.btn:disabled');
    const [on] = rulesWith(PRIMITIVES, `${ON}:disabled`);
    expect(ownValue(on!, 'border-color')).toBe('var(--mark)');
    expect(ownValue(on!, 'font-weight')).toBe('600');
    expect(ownValue(on!, 'color')).toBeNull();
    expect(ownValue(on!, 'background')).toBeNull();
    expect(PRIMITIVES.index(on!)).toBeGreaterThan(PRIMITIVES.index(off!));
  });

  it('holds the width of its words open at both weights on a button that switches', () => {
    for (const [held, drawn] of [
      ['.btn[data-words]::before', ON],
      ['.btn[data-words]::after', '.btn'],
    ] as const) {
      expect(declaration(PRIMITIVES, held, 'content'), held).toBe('attr(data-words)');
      expect(declaration(PRIMITIVES, held, 'visibility'), held).toBe('hidden');
      expect(declaration(PRIMITIVES, held, 'font-weight'), held).toBe(
        declaration(PRIMITIVES, drawn, 'font-weight'),
      );
    }
  });

  it('stands the cross of a filter that is on a gap from its words, and holds that gap open', () => {
    const cross = ".btn[data-words] > [aria-hidden='true']";
    expect(declaration(PRIMITIVES, cross, 'display')).toBe('inline-block');
    expect(declaration(PRIMITIVES, cross, 'margin-inline-start')).toBe(
      declaration(PRIMITIVES, '.btn', 'gap'),
    );
    for (const held of ['::before', '::after']) {
      expect(
        declaration(PRIMITIVES, `.btn[data-words*='×']${held}`, 'padding-inline-end'),
        held,
      ).toBe(declaration(PRIMITIVES, '.btn', 'gap'));
    }
  });

  it('gives every button that switches the words that hold its width', () => {
    const named = (node: TemplateNode, attribute: string) =>
      (node.props ?? []).find((prop) => (prop.arg?.content ?? prop.name) === attribute);
    const hasWords = (node: TemplateNode): boolean =>
      (node.children ?? []).some((child) =>
        child.tag ? hasWords(child) : child.loc.source.trim() !== '',
      );
    const switches = vueFiles(SRC).flatMap((file) =>
      elementsOf(readFileSync(file, 'utf8'))
        .filter((node) =>
          (node.props ?? []).some(
            (prop) =>
              prop.name === 'class' && prop.value?.content.split(/\s+/).includes('btn') === true,
          ),
        )
        .filter((node) => named(node, 'aria-pressed') && hasWords(node))
        .map((node) => ({ file: relative(SRC, file), holds: Boolean(named(node, 'data-words')) })),
    );
    expect(switches.filter(({ holds }) => holds).length).toBeGreaterThan(0);
    expect(switches.filter(({ holds }) => !holds)).toEqual([]);
  });

  it('holds the width of the very words a button shows, where they are written out by hand', () => {
    const wordsOf = (node: TemplateNode): string =>
      (node.children ?? [])
        .map((child) => (child.tag ? wordsOf(child) : String(child.content ?? '')))
        .join('');
    const spaceless = (words: string) => words.replace(/\s+/g, '');
    const written = vueFiles(SRC).flatMap((file) =>
      elementsOf(readFileSync(file, 'utf8')).flatMap((node) => {
        const held = node.props?.find((prop) => prop.name === 'data-words')?.value?.content;
        return held === undefined
          ? []
          : [{ held: spaceless(held), shown: spaceless(wordsOf(node)) }];
      }),
    );
    expect(written.length).toBeGreaterThan(0);
    expect(written.map(({ held }) => held)).toEqual(written.map(({ shown }) => shown));
  });

  it('darkens the fill under the pointer and pressed, and never dims the button (T229)', () => {
    const states: Array<[string, string, string]> = [
      ['.btn--primary', '--brand-fill-hover', '--brand-fill-pressed'],
      ['.btn--secondary', '--mm-white-hover', '--mm-white-pressed'],
      ['.btn--destructive', '--mm-grey-hover', '--mm-grey-pressed'],
      ['.btn--secondary.btn--destructive', '--mm-white-hover', '--mm-white-pressed'],
      [ON, '--on-fill-hover', '--on-fill-pressed'],
    ];
    for (const [button, hover, pressed] of states) {
      const unheld = ":not(:disabled, [aria-disabled='true'])";
      expect(declaration(PRIMITIVES, `${button}:hover${unheld}`, 'background'), button).toBe(
        `var(${hover})`,
      );
      expect(declaration(PRIMITIVES, `${button}:active${unheld}`, 'background'), button).toBe(
        `var(${pressed})`,
      );
    }
    PRIMITIVES.walkRules((rule) => {
      if (!rule.selectors.some((s) => s.startsWith('.btn'))) return;
      expect(ownValue(rule, 'opacity'), rule.selector).toBeNull();
    });
  });

  it('has one disabled state, and it does not rely on text contrast', () => {
    expect(rulesWith(PRIMITIVES, '.btn:disabled')).toHaveLength(1);
    expect(rulesWith(PRIMITIVES, ".btn[aria-disabled='true']")).toEqual(
      rulesWith(PRIMITIVES, '.btn:disabled'),
    );
    expect(declaration(PRIMITIVES, '.btn:disabled', 'color')).toBe('var(--mm-text-muted-on-beige)');
    expect(declaration(PRIMITIVES, '.btn:disabled', 'background')).toBe('var(--mm-beige)');
  });

  it('left-aligns fields', () => {
    expect(declaration(PRIMITIVES, '.field', 'text-align')).toBe('left');
  });

  it('keeps a select inside its column, whatever its options say', () => {
    expect(declaration(PRIMITIVES, '.field--select', 'min-width')).toBe('0');
  });

  it("draws a select's chevron itself, from a file, and leaves room for it", () => {
    expect(declaration(PRIMITIVES, '.field--select', 'appearance')).toBe('none');
    expect(declaration(PRIMITIVES, '.field--select', 'padding-right')).toBe(
      'calc(var(--space-3) + var(--space-3) + var(--space-3))',
    );
    expect(declaration(PRIMITIVES, '.field--select', 'background-image')).toBe(
      "url('/icons/select-chevron.svg')",
    );
    expect(declaration(PRIMITIVES, '.field--select', 'background-repeat')).toBe('no-repeat');
    expect(declaration(PRIMITIVES, '.field--select', 'background-position')).toBe(
      'right var(--space-3) center',
    );
    expect(declaration(PRIMITIVES, '.field--select', 'background-size')).toBe(
      'var(--space-3) var(--space-2)',
    );
    expect(declaration(PRIMITIVES, '.field--select', 'text-overflow')).toBe('ellipsis');
  });

  it('keeps a disabled select its chevron, muted, in the one disabled state', () => {
    expect(declaration(PRIMITIVES, '.field--select:disabled', 'background-image')).toBe(
      "url('/icons/select-chevron-disabled.svg')",
    );
    expect(declaration(PRIMITIVES, '.field--select:disabled', 'opacity')).toBe('1');
    expect(declaration(PRIMITIVES, '.field:disabled', 'background-color')).toBe('var(--mm-beige)');
    expect(declaration(PRIMITIVES, '.field:disabled', 'background')).toBeNull();
  });

  it("keeps the browser's own arrow in forced colours", () => {
    let forced: postcss.AtRule | null = null;
    PRIMITIVES.walkAtRules('media', (atRule) => {
      if (atRule.params === '(forced-colors: active)') forced = atRule;
    });
    expect(declaration(forced, '.field--select', 'appearance')).toBe('auto');
    expect(declaration(forced, '.field--select', 'background-image')).toBe('none');
    expect(declaration(forced, '.field--select', 'padding-right')).toBe('var(--space-3)');
    expect(declaration(forced, '.field--select:disabled', 'background-image')).toBe('none');
  });

  it("draws the chevron's two files in the tokens' own ink", () => {
    const file = (name: string) =>
      readFileSync(resolvePath(process.cwd(), 'public/icons', name), 'utf8');
    const attribute = (svg: string, name: string) =>
      new RegExp(`\\s${name}="([^"]+)"`).exec(svg)?.[1] ?? null;
    const black = declaration(BASE, ':root', '--mm-black');
    const muted = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(
      declaration(BASE, ':root', '--mm-text-muted-on-beige') ?? '',
    );
    const blackAsRgb = [1, 3, 5].map((at) => parseInt(black!.slice(at, at + 2), 16).toString());
    expect(muted?.slice(1, 4)).toEqual(blackAsRgb);

    const enabled = file('select-chevron.svg');
    expect(attribute(enabled, 'stroke')).toBe(black);
    expect(attribute(enabled, 'stroke-opacity')).toBeNull();

    const disabled = file('select-chevron-disabled.svg');
    expect(attribute(disabled, 'stroke')).toBe(black);
    expect(attribute(disabled, 'stroke-opacity')).toBe(muted?.[4]);
  });

  it('draws nothing around a focused field, the browser default included', () => {
    for (const field of ['input:focus', 'textarea:focus', 'select:focus']) {
      expect(declaration(PRIMITIVES, field, 'outline'), field).toBe('none');
      for (const property of ['box-shadow', 'border', 'border-color', 'background']) {
        expect(declaration(PRIMITIVES, field, property), `${field} ${property}`).toBeNull();
      }
    }
    expect(rulesWith(PRIMITIVES, '.field:focus-visible')).toEqual([]);
    expect(rulesWith(PRIMITIVES, '.field:focus')).toEqual([]);
  });

  it('draws a grey border on a focused button, taking no room', () => {
    expect(declaration(BASE, ':root', '--focus-border-width')).toBe('2px');
    expect(declaration(BASE, ':root', '--focus-border')).toBe('var(--mark)');
    expect(declaration(BASE, ':root', '--focus-border-offset')).toBe(
      'calc(-1 * var(--focus-border-width))',
    );
    const buttons = [
      '.btn:focus-visible',
      '.add-row:focus-visible',
      '.drag-handle:focus-visible',
      '.step-button:focus-visible',
      'button:focus-visible',
      "[role='button']:focus-visible",
    ];
    for (const button of buttons) {
      expect(declaration(PRIMITIVES, button, 'outline'), button).toBe(
        'var(--focus-border-width) solid var(--focus-border)',
      );
      expect(declaration(PRIMITIVES, button, 'outline-offset'), button).toBe(
        'var(--focus-border-offset)',
      );
      expect(declaration(PRIMITIVES, button, 'box-shadow'), button).toBeNull();
    }
  });

  it('takes the deep line where the grey would not show, or would read as the edge of a toggle that is on', () => {
    expect(declaration(BASE, ':root', '--brand-focus')).toBe('var(--focus-border-on-fill)');
    for (const button of ['.btn--destructive', ON]) {
      expect(declaration(PRIMITIVES, button, '--focus-border'), button).toBe(
        'var(--focus-border-on-fill)',
      );
    }
  });

  it('gives every other control the soft halo rather than a ring', () => {
    expect(declaration(BASE, ':root', '--focus-halo')).toBe(
      '0 0 0 2px white, 0 0 0 5px rgba(119, 116, 116, 0.35)',
    );
    expect(declaration(BASE, ':root', '--focus-halo-on-dark')).toBe(
      '0 0 0 3px rgba(255, 255, 255, 0.35)',
    );
    const controls = [
      'a:not(.btn):focus-visible',
      'summary:focus-visible',
      "[tabindex='0']:not(.btn, button, [role='button']):focus-visible",
    ];
    for (const control of controls) {
      expect(declaration(PRIMITIVES, control, 'box-shadow'), control).toBe('var(--focus-halo)');
      expect(declaration(PRIMITIVES, control, 'outline'), control).toBe('none');
    }
  });

  it('owns the add-row control, so five files stop owning a copy of it', () => {
    expect(rulesWith(PRIMITIVES, '.add-row')).not.toHaveLength(0);
    expect(declaration(PRIMITIVES, '.add-row', 'align-items')).toBe('center');
    expect(declaration(PRIMITIVES, '.add-row', 'justify-content')).toBe('center');
  });

  it('sizes the add-row icon from its own type rather than a literal', () => {
    for (const property of ['width', 'height']) {
      expect(declaration(PRIMITIVES, '.add-row__icon', property)).toMatch(/em$/);
    }
  });

  it('makes a link on a line of its own a target, in the link ink', () => {
    expect(declaration(PRIMITIVES, '.link-alone', 'display')).toBe('inline-flex');
    expect(declaration(PRIMITIVES, '.link-alone', 'align-items')).toBe('center');
    expect(declaration(PRIMITIVES, '.link-alone', 'min-height')).toBe('var(--target-min)');
    expect(declaration(PRIMITIVES, '.link-alone', 'padding')).toBeNull();
    expect(declaration(PRIMITIVES, '.link-alone', 'color')).toBe('var(--mm-text-link)');
    expect(declaration(PRIMITIVES, '.link-alone', 'font-size')).toBe('var(--text-sm)');
    expect(declaration(PRIMITIVES, '.link-alone', 'text-decoration')).toBe('none');
    expect(declaration(PRIMITIVES, '.link-alone:hover', 'text-decoration')).toBe('underline');
  });

  it('owns the link on a line of its own, so the sign-in pages stop owning a copy of it', () => {
    const NAMES_A_LINK_CLASS = /\.link(-alone)?(?![\w-])/;
    const views = [
      'EmailVerificationView',
      'LoginView',
      'PasswordResetRequestView',
      'PasswordResetView',
    ];
    for (const view of views) {
      const { descriptor } = parseSfc(readFileSync(join(SRC, `views/${view}.vue`), 'utf8'));
      for (const style of descriptor.styles) {
        const copies: string[] = [];
        postcss.parse(style.content).walkRules((rule) => {
          if (rule.selectors.some((selector) => NAMES_A_LINK_CLASS.test(selector))) {
            copies.push(rule.selector);
          }
        });
        expect(copies, view).toEqual([]);
      }
      expect(descriptor.template?.content, view).toContain('class="link-alone"');
    }
  });

  it("eases a link's colour alone, so its focus halo appears at once", () => {
    expect(declaration(MAIN, 'a', 'transition')).toBe('color 0.4s');
  });

  function drawsAs(selector: string, drawn: Record<string, string | null>): void {
    for (const [property, value] of Object.entries(drawn)) {
      expect(declaration(PRIMITIVES, selector, property), `${selector} ${property}`).toBe(value);
    }
  }

  function comesAfter(later: string, ...earlier: string[]): void {
    const [last] = rulesWith(PRIMITIVES, later);
    for (const selector of earlier) {
      for (const rule of rulesWith(PRIMITIVES, selector)) {
        expect(PRIMITIVES.index(last!), `${later} after ${selector}`).toBeGreaterThan(
          PRIMITIVES.index(rule),
        );
      }
    }
  }

  function shade(ink: string, percent: number): string {
    return `color-mix(in srgb, var(${ink}) ${percent}%, transparent)`;
  }

  it('makes a button that holds one sign a square of its own height, in either height', () => {
    drawsAs('.btn--sign', { width: 'var(--control-height)', padding: '0', flex: 'none' });
    drawsAs('.btn--compact.btn--sign', { width: 'var(--control-height-compact)' });
    drawsAs('.btn--sign > svg', { width: 'var(--space-4)', height: 'var(--space-4)' });
    comesAfter('.btn--sign', '.btn', '.btn--compact');
  });

  it('makes a quiet sign a square in either height, with a smaller drawing in the compact one', () => {
    drawsAs('.quiet-sign', {
      width: 'var(--control-height)',
      height: 'var(--control-height)',
      border: 'none',
    });
    drawsAs('.quiet-sign > svg', { width: '20px', height: '20px' });
    drawsAs('.quiet-sign--compact', {
      width: 'var(--control-height-compact)',
      height: 'var(--control-height-compact)',
    });
    drawsAs('.quiet-sign--compact > svg', { width: 'var(--space-4)', height: 'var(--space-4)' });
    comesAfter('.quiet-sign--compact', '.quiet-sign');
    comesAfter('.quiet-sign--compact > svg', '.quiet-sign > svg');
  });

  it('gives a quiet sign a ground only under the pointer, held down, or while what it opens is open', () => {
    drawsAs('.quiet-sign', { background: 'none', color: 'var(--mm-text-muted-on-beige)' });
    for (const state of [':hover', "[aria-expanded='true']"]) {
      drawsAs(`.quiet-sign${state}`, {
        background: shade('--mm-black', 8),
        color: 'var(--mm-black)',
      });
    }
    drawsAs('.quiet-sign:active', {
      background: shade('--mm-black', 16),
      color: 'var(--mm-black)',
    });
    comesAfter('.quiet-sign:active', '.quiet-sign:hover', ".quiet-sign[aria-expanded='true']");
  });

  it('turns a quiet sign white on a dark ground, open and focused included', () => {
    drawsAs('.quiet-sign--on-dark', {
      color: 'var(--mm-white)',
      '--focus-border': 'var(--mm-white)',
    });
    for (const state of [':hover', "[aria-expanded='true']"]) {
      drawsAs(`.quiet-sign--on-dark${state}`, {
        background: shade('--mm-white', 12),
        color: 'var(--mm-white)',
      });
    }
    drawsAs('.quiet-sign--on-dark:active', {
      background: shade('--mm-white', 24),
      color: 'var(--mm-white)',
    });
    comesAfter(
      '.quiet-sign--on-dark:active',
      '.quiet-sign:active',
      '.quiet-sign--on-dark:hover',
      ".quiet-sign--on-dark[aria-expanded='true']",
    );
    comesAfter('.quiet-sign--on-dark:hover', '.quiet-sign:hover', '.quiet-sign:active');
  });

  it('draws a disabled quiet sign with no ground and a faint ink, whatever the pointer does', () => {
    const off = ".quiet-sign:is(:disabled, [aria-disabled='true'])";
    drawsAs(off, { background: 'none', color: 'var(--mm-border)', cursor: 'not-allowed' });
    comesAfter(off, '.quiet-sign:active', '.quiet-sign--on-dark:active');
  });

  it('makes a button that reads as a link a target in the link ink, with no box', () => {
    drawsAs('.link-button', {
      padding: '0',
      border: 'none',
      background: 'none',
      font: 'inherit',
      color: 'var(--mm-text-link)',
      'min-height': 'var(--target-min)',
      'text-decoration': 'none',
      'text-underline-offset': '2px',
      '--focus-border-offset': 'var(--focus-border-width)',
    });
    drawsAs('.link-button--small', { 'font-size': 'var(--text-xs)' });
    comesAfter('.link-button--small', '.link-button');
  });

  it('underlines a button that reads as a link under the pointer and held down, and at rest inside a sentence', () => {
    for (const state of [':hover', ':active']) {
      drawsAs(`.link-button${state}`, { 'text-decoration': 'underline', background: null });
    }
    drawsAs('.link-button--in-text', {
      display: 'inline',
      'min-height': '0',
      'text-decoration': 'underline',
    });
    comesAfter('.link-button--in-text', '.link-button');
  });

  it('mutes a disabled button that reads as a link and leaves its words without a line', () => {
    drawsAs('.link-button:disabled', {
      color: 'var(--mm-text-muted-on-beige)',
      'text-decoration': 'none',
      cursor: 'not-allowed',
    });
    comesAfter(
      '.link-button:disabled',
      '.link-button--in-text',
      '.link-button:hover',
      '.link-button:active',
    );
  });

  it("makes a menu's row a target on one line, beige under the pointer or the keyboard", () => {
    drawsAs('.menu-row', {
      'min-height': 'var(--target-min)',
      padding: 'var(--space-2) var(--space-3)',
      'font-size': 'var(--text-sm)',
      'white-space': 'nowrap',
      background: 'var(--mm-white)',
      color: 'var(--mm-black)',
    });
    for (const state of [':hover', ':focus-visible']) {
      drawsAs(`.menu-row${state}`, { background: 'var(--mm-beige)' });
    }
    drawsAs('.menu-row:active', { background: 'var(--mm-beige-hover)' });
    comesAfter('.menu-row:active', '.menu-row:hover', '.menu-row:focus-visible');
  });

  it("keeps a disabled menu's row white and muted, under the pointer included", () => {
    const off = ".menu-row[aria-disabled='true']";
    drawsAs(off, {
      background: 'var(--mm-white)',
      color: 'var(--mm-text-muted-on-beige)',
      cursor: 'not-allowed',
    });
    comesAfter(off, '.menu-row:hover', '.menu-row:focus-visible', '.menu-row:active');
  });

  it("draws the halo of a menu's link inside it, where the list cannot clip it", () => {
    drawsAs('a.menu-row:focus-visible', { 'box-shadow': 'var(--focus-halo-inset)' });
    comesAfter('a.menu-row:focus-visible', 'a:not(.btn):focus-visible');
  });

  it('makes a tab a target in muted words that darken under the pointer, with no ground', () => {
    drawsAs('.tab', {
      'min-height': 'var(--target-min)',
      padding: 'var(--space-3) var(--space-2)',
      'font-size': 'var(--text-sm)',
      background: 'none',
      color: 'var(--mm-text-muted)',
      'border-bottom': '2px solid transparent',
      'margin-bottom': '-1px',
    });
    for (const state of [':hover', ':active']) {
      drawsAs(`.tab${state}`, { color: 'var(--mm-black)', background: null });
    }
  });

  it("stands the open tab's bold black words over the brand's line, told by aria-selected alone", () => {
    drawsAs(".tab[aria-selected='true']", {
      'border-bottom-color': 'var(--brand-line)',
      color: 'var(--mm-black)',
      'font-weight': '600',
    });
    const classes = new Set<string>();
    PRIMITIVES.walkRules((rule) => {
      for (const name of rule.selector.match(/\.tab[\w-]*/g) ?? []) classes.add(name);
    });
    expect([...classes]).toEqual(['.tab']);
  });

  it('is loaded by the app', () => {
    const imports: string[] = [];
    MAIN.walkAtRules('import', (atRule) => {
      imports.push(atRule.params);
    });
    expect(imports).toContain("'./primitives.css' layer(global)");
  });

  it("holds every global rule in the global layer, so a component's own rule outranks it", () => {
    const outside: string[] = [];
    for (const node of MAIN.nodes) {
      if (node.type === 'comment') continue;
      if (
        node.type === 'atrule' &&
        node.name === 'import' &&
        /\slayer\(global\)$/.test(node.params)
      )
        continue;
      if (node.type === 'atrule' && node.name === 'layer' && node.params === 'global') continue;
      outside.push(node.toString().split('\n')[0] ?? '');
    }
    expect(outside).toEqual([]);
    for (const sheet of [BASE, PRIMITIVES]) {
      const layers: string[] = [];
      sheet.walkAtRules('layer', (atRule) => {
        layers.push(atRule.params);
      });
      expect(layers, 'a global sheet names no layer of its own').toEqual([]);
    }
  });
});
