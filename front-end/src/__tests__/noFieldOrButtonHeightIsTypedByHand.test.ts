import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import postcss, { type Rule } from 'postcss';
import { babelParse, parse } from 'vue/compiler-sfc';

const SRC = resolvePath(process.cwd(), 'src');

interface Finding {
  selector: string;
  declaration: string;
  control: string;
}

interface FoundInAFile extends Finding {
  file: string;
}

interface AllowedHeight {
  file: string;
  selector: string;
  declaration: string;
  reason: string;
}

const ALLOWED_HEIGHTS: AllowedHeight[] = [
  {
    file: 'components/CodeInput.vue',
    selector: '.code-input',
    declaration: 'height: 48px',
    reason:
      'The emailed sign-in code is the one field read at a glance, so it is larger on purpose, and 48px is already past a phone target of 44px.',
  },
];

const HEIGHT_PROPERTY = /^(?:min-|max-)?(?:height|block-size)$/;
const NUMBER_WITH_A_UNIT = /(?<![\w-])(\d*\.?\d+)[a-z]+/gi;
const PRIMITIVE = /^(field|btn)(?:--|$)/;
const REACHES_INTO = new Set(['deep', 'slotted', 'global', 'v-deep', 'v-slotted', 'v-global']);
const MATCHES_ANY = new Set(['is', 'where', 'matches']);
const DRAWN_BESIDE = new Set(['before', 'after', 'first-line', 'first-letter']);

type TemplateNode = {
  tag?: string;
  children?: TemplateNode[];
  props?: {
    name: string;
    value?: { content: string };
    arg?: { content?: string };
    exp?: { loc: { source: string } };
  }[];
};

type ClassExpression = {
  type: string;
  value?: string;
  name?: string;
  operator?: string;
  expression?: ClassExpression;
  left?: ClassExpression;
  right?: ClassExpression;
  consequent?: ClassExpression;
  alternate?: ClassExpression;
  elements?: (ClassExpression | null)[];
  expressions?: ClassExpression[];
  quasis?: { value: { cooked?: string | null } }[];
  properties?: { type: string; computed?: boolean; key: ClassExpression }[];
};

interface Compound {
  classes: string[];
  functions: { name: string; argument: string }[];
  drawsBeside: boolean;
}

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return vueFiles(full);
    return full.endsWith('.vue') ? [full] : [];
  });
}

function elementsOf(source: string): TemplateNode[] {
  const walk = (node: TemplateNode): TemplateNode[] => [
    ...(node.tag ? [node] : []),
    ...(node.children ?? []).flatMap(walk),
  ];
  const root = parse(source).descriptor.template?.ast as unknown as TemplateNode | undefined;
  return root ? walk(root) : [];
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

function wholeWordsOf(literal: ClassExpression): string[] {
  const texts = (literal.quasis ?? []).map((quasi) => quasi.value.cooked ?? '');
  const last = texts.length - 1;
  const endsAWord = (index: number) =>
    /\s$/.test(texts[index]) || (index === 0 && texts[index] === '');
  const startsAWord = (index: number) =>
    /^\s/.test(texts[index]) || (index === last && texts[index] === '');
  return texts.flatMap((text, index) => {
    const words = wordsOf(text);
    const written = words.slice(
      index > 0 && !/^\s/.test(text) ? 1 : 0,
      index < last && !/\s$/.test(text) ? words.length - 1 : words.length,
    );
    const chosen =
      index < last && endsAWord(index) && startsAWord(index + 1)
        ? classesNamedBy(literal.expressions?.[index])
        : [];
    return [...written, ...chosen];
  });
}

function classesNamedBy(spoken: ClassExpression | null | undefined): string[] {
  switch (spoken?.type) {
    case 'StringLiteral':
      return wordsOf(spoken.value ?? '');
    case 'TemplateLiteral':
      return wholeWordsOf(spoken);
    case 'ArrayExpression':
      return (spoken.elements ?? []).flatMap(classesNamedBy);
    case 'ObjectExpression':
      return (spoken.properties ?? []).flatMap((property) => {
        if (property.type !== 'ObjectProperty') return [];
        if (!property.computed && property.key.type === 'Identifier')
          return wordsOf(property.key.name ?? '');
        return classesNamedBy(property.key);
      });
    case 'ConditionalExpression':
      return [...classesNamedBy(spoken.consequent), ...classesNamedBy(spoken.alternate)];
    case 'LogicalExpression':
      return [
        ...(spoken.operator === '&&' ? [] : classesNamedBy(spoken.left)),
        ...classesNamedBy(spoken.right),
      ];
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
      return classesNamedBy(spoken.expression);
    default:
      return [];
  }
}

function classesOf(element: TemplateNode): string[] {
  const written = wordsOf(
    element.props?.find((prop) => prop.name === 'class')?.value?.content ?? '',
  );
  const bound = element.props?.find((prop) => prop.name === 'bind' && prop.arg?.content === 'class')
    ?.exp?.loc.source;
  if (!bound) return written;
  const [statement] = babelParse(`(${bound})`, { plugins: ['typescript'] }).program.body;
  const spoken = (statement as unknown as { expression: ClassExpression }).expression;
  return [...written, ...classesNamedBy(spoken)];
}

function sharedControlOf(classes: string[]): string | null {
  if (classes.includes('field--textarea')) return null;
  if (classes.includes('field')) return '.field';
  if (classes.includes('btn')) return '.btn';
  return null;
}

function classesBesideASharedControl(source: string): Map<string, string> {
  const beside = new Map<string, string>();
  for (const element of elementsOf(source)) {
    const classes = classesOf(element);
    const control = sharedControlOf(classes);
    if (!control) continue;
    for (const name of classes) {
      if (!PRIMITIVE.test(name)) beside.set(name, control);
    }
  }
  return beside;
}

function splitOutsideBrackets(text: string, separates: (char: string) => boolean): string[] {
  const pieces = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0 && separates(char)) pieces.push('');
    else pieces[pieces.length - 1] += char;
  }
  return pieces.map((piece) => piece.trim()).filter(Boolean);
}

const alternativesOf = (list: string) => splitOutsideBrackets(list, (char) => char === ',');

const lastCompoundOf = (selector: string) =>
  splitOutsideBrackets(selector, (char) => /[\s>+~]/.test(char)).pop() ?? '';

function closingBracketOf(text: string, opening: number): number {
  let depth = 0;
  for (let index = opening; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') depth -= 1;
    if (depth === 0) return index;
  }
  return text.length;
}

function readCompound(compound: string): Compound {
  const read: Compound = { classes: [], functions: [], drawsBeside: false };
  let rest = compound;
  while (rest) {
    const named = rest.match(/^\.([\w-]+)/);
    const pseudo = rest.match(/^(::?)([\w-]+)(\()?/);
    if (named) {
      read.classes.push(named[1]);
      rest = rest.slice(named[0].length);
    } else if (pseudo) {
      const [whole, colons, name, opens] = pseudo;
      const element = colons === '::' ? !REACHES_INTO.has(name) : DRAWN_BESIDE.has(name);
      if (element) read.drawsBeside = true;
      const closing = opens ? closingBracketOf(rest, whole.length - 1) : whole.length - 1;
      if (opens) read.functions.push({ name, argument: rest.slice(whole.length, closing) });
      rest = rest.slice(closing + 1);
    } else {
      rest = rest.slice(1);
    }
  }
  return read;
}

function subjectsOf(selector: string): string[][] {
  const { classes, functions, drawsBeside } = readCompound(lastCompoundOf(selector));
  if (drawsBeside) return [];
  const reach = functions.filter(({ name }) => REACHES_INTO.has(name)).pop();
  if (reach) return alternativesOf(reach.argument).flatMap(subjectsOf);
  return functions
    .filter(({ name }) => MATCHES_ANY.has(name))
    .reduce(
      (subjects, { argument }) =>
        subjects.flatMap((own) =>
          alternativesOf(argument)
            .flatMap(subjectsOf)
            .map((inner) => [...own, ...inner]),
        ),
      [classes],
    );
}

function controlAmong(classes: string[], beside: Map<string, string>): string | null {
  if (classes.includes('field--textarea')) return null;
  const primitive = classes.map((name) => name.match(PRIMITIVE)).find(Boolean);
  if (primitive) return `.${primitive[1]}`;
  return classes.map((name) => beside.get(name)).find(Boolean) ?? null;
}

function controlReachedBy(selector: string, beside: Map<string, string>): string | null {
  const withoutAttributes = selector.replace(/\[[^\]]*\]/g, '');
  return (
    subjectsOf(withoutAttributes)
      .map((classes) => controlAmong(classes, beside))
      .find(Boolean) ?? null
  );
}

const isATypedHeight = (property: string, value: string) =>
  HEIGHT_PROPERTY.test(property) &&
  [...value.matchAll(NUMBER_WITH_A_UNIT)].some(([, number]) => Number(number) !== 0);

function ruleHolding(node: { parent?: unknown }): Rule | null {
  const above = node.parent as (Rule & { type: string }) | undefined;
  if (!above) return null;
  return above.type === 'rule' ? above : ruleHolding(above);
}

function selectorsOf(rule: Rule): string[] {
  const outer = ruleHolding(rule);
  if (!outer) return rule.selectors;
  const within = `:is(${selectorsOf(outer).join(', ')})`;
  return rule.selectors.map((selector) =>
    selector.includes('&') ? selector.replaceAll('&', within) : `${within} ${selector}`,
  );
}

function typedHeightsInStyleBlocks(source: string): Finding[] {
  const beside = classesBesideASharedControl(source);
  const findings: Finding[] = [];
  for (const style of parse(source).descriptor.styles) {
    postcss.parse(style.content).walkDecls((declaration) => {
      const rule = ruleHolding(declaration);
      if (!rule || !isATypedHeight(declaration.prop, declaration.value)) return;
      for (const selector of selectorsOf(rule)) {
        const control = controlReachedBy(selector, beside);
        if (control)
          findings.push({
            selector,
            declaration: `${declaration.prop}: ${declaration.value}`,
            control,
          });
      }
    });
  }
  return findings;
}

function typedHeightsInStyleAttributes(source: string): Finding[] {
  return elementsOf(source).flatMap((element) => {
    const control = sharedControlOf(classesOf(element));
    const written = element.props?.find((prop) => prop.name === 'style')?.value?.content;
    if (!control || !written) return [];
    return postcss.parse(written).nodes.flatMap((node) =>
      node.type === 'decl' && isATypedHeight(node.prop, node.value)
        ? [
            {
              selector: `<${element.tag} style>`,
              declaration: `${node.prop}: ${node.value}`,
              control,
            },
          ]
        : [],
    );
  });
}

function typedHeightsOf(source: string): Finding[] {
  return [...typedHeightsInStyleBlocks(source), ...typedHeightsInStyleAttributes(source)];
}

const lists = (allowed: AllowedHeight, found: FoundInAFile) =>
  allowed.file === found.file &&
  allowed.selector === found.selector &&
  allowed.declaration === found.declaration;

function unlistedHeights(found: FoundInAFile[], allowed: AllowedHeight[]): string[] {
  return found
    .filter((finding) => !allowed.some((entry) => lists(entry, finding)))
    .map(
      ({ file, selector, declaration, control }) =>
        `${file}: "${selector}" sets ${declaration} on a ${control}`,
    );
}

function staleAllowances(found: FoundInAFile[], allowed: AllowedHeight[]): string[] {
  return allowed
    .filter((entry) => !found.some((finding) => lists(entry, finding)))
    .map(
      ({ file, selector, declaration }) =>
        `${file}: "${selector}" no longer sets ${declaration} on a shared field or button`,
    );
}

function typedHeightsOfTheApp(): FoundInAFile[] {
  return vueFiles(SRC).flatMap((path) =>
    typedHeightsOf(readFileSync(path, 'utf-8')).map((finding) => ({
      file: relative(SRC, path),
      ...finding,
    })),
  );
}

describe('typedHeightsOf, on a component written for it', () => {
  const sfc = (template: string, style = '') =>
    `<script setup lang="ts"></script>\n<template>${template}</template>\n<style scoped>${style}</style>`;

  it('refuses a height on a class that stands beside .field', () => {
    const source = sfc('<input class="field narrow" />', '.narrow { height: 32px; }');
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.narrow', declaration: 'height: 32px', control: '.field' },
    ]);
  });

  it('refuses a height on a class that stands beside .btn', () => {
    const source = sfc(
      '<button class="btn btn--primary tall">Save</button>',
      '.tall { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.tall', declaration: 'height: 40px', control: '.btn' },
    ]);
  });

  it("refuses a height that reaches a child component's field through :deep()", () => {
    const source = sfc(
      '<SearchPicker class="picker" />',
      '.picker :deep(.field) { height: 28px; }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.picker :deep(.field)', declaration: 'height: 28px', control: '.field' },
    ]);
  });

  for (const selector of ['.row .field', '.field--select', '.btn--compact:hover', '.row > .btn']) {
    it(`refuses a height on a rule that names the primitive: ${selector}`, () => {
      const source = sfc('<div class="row"></div>', `${selector} { height: 30px; }`);
      expect(typedHeightsOf(source)).toHaveLength(1);
    });
  }

  for (const property of [
    'height',
    'min-height',
    'max-height',
    'block-size',
    'min-block-size',
    'max-block-size',
  ]) {
    it(`refuses ${property} typed by hand`, () => {
      const source = sfc('<input class="field own" />', `.own { ${property}: 2rem; }`);
      expect(typedHeightsOf(source)).toEqual([
        { selector: '.own', declaration: `${property}: 2rem`, control: '.field' },
      ]);
    });
  }

  it('refuses a sum on a token, which is a third height', () => {
    const source = sfc(
      '<input class="field own" />',
      '.own { height: calc(var(--control-height) + 12px); }',
    );
    expect(typedHeightsOf(source)).toHaveLength(1);
  });

  for (const value of [
    'var(--control-height)',
    'var(--control-height-compact)',
    'max(var(--control-height), var(--target-min))',
    'auto',
    'none',
    '0',
    '0px',
    '100%',
    'fit-content',
    'inherit',
  ]) {
    it(`allows a height of ${value}`, () => {
      const source = sfc('<input class="field own" />', `.own { height: ${value}; }`);
      expect(typedHeightsOf(source)).toEqual([]);
    });
  }

  it('leaves alone a class no field or button wears, and one that only starts alike', () => {
    const source = sfc(
      '<div class="row"><input class="field own" /><label class="field-label own-label"></label></div>',
      '.row { height: 40px; } .own-label { height: 28px; } .field-label { min-height: 28px; } .btn-row { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone a row that only holds a field, and what a :not() names', () => {
    const source = sfc(
      '<div class="row"><input class="field own" /></div>',
      '.row:has(.field) { min-height: 40px; } .row:not(.own) { height: 40px; } [data-kind=".field"] { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone a width, a padding and a line height', () => {
    const source = sfc(
      '<input class="field own" />',
      '.own { width: 200px; max-width: 12rem; padding: 4px; line-height: 20px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('reads a class a :class gives, quoted or as a key', () => {
    const source = sfc(
      `<input class="field" :class="[wide ? 'roomy' : 'snug', { pressed: on }]" />`,
      '.roomy { height: 40px; } .pressed { min-height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.roomy', declaration: 'height: 40px', control: '.field' },
      { selector: '.pressed', declaration: 'min-height: 40px', control: '.field' },
    ]);
  });

  it('reads a primitive a :class gives', () => {
    const source = sfc(
      `<button :class="['btn', primary ? 'btn--primary' : 'btn--secondary']" class="tall"></button>`,
      '.tall { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toHaveLength(1);
  });

  it('leaves alone a variable named field, which is no class', () => {
    const source = sfc(
      '<div v-for="field in fields" class="card" :class="{ wide: field.required }"></div>',
      '.card { min-height: 120px; } .wide { height: 80px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone a text area, whose height is its own', () => {
    const source = sfc(
      '<textarea class="field field--textarea notes"></textarea>',
      '.notes { min-height: 160px; } .field--textarea { max-height: 320px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('reads each selector of a list apart, and a rule in a media query', () => {
    const source = sfc(
      '<input class="field own" /><p class="note"></p>',
      '@media (width <= 640px) { .note, .own { height: 44px; } }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.own', declaration: 'height: 44px', control: '.field' },
    ]);
  });

  it('finds a control however deep it stands', () => {
    const source = sfc(
      '<div><template v-if="open"><AppDialog><input class="field own" /></AppDialog></template></div>',
      '.own { height: 30px; }',
    );
    expect(typedHeightsOf(source)).toHaveLength(1);
  });

  for (const selector of [
    '.row :is(.own, .note)',
    '.row :where(.note, .own):hover',
    '.picker:deep(.field)',
    '.picker ::v-deep(.field)',
    '.picker :deep(.row .own)',
  ]) {
    it(`refuses a height on a rule that reaches the control inside a function: ${selector}`, () => {
      const source = sfc(
        '<div class="row"><input class="field own" /><p class="note"></p></div>',
        `${selector} { height: 30px; }`,
      );
      expect(typedHeightsOf(source)).toEqual([
        { selector, declaration: 'height: 30px', control: '.field' },
      ]);
    });
  }

  it('refuses a height in a rule nested in the rule of the control', () => {
    const source = sfc(
      '<input class="field own" />',
      '.own { &:hover { height: 30px; } .mark { height: 8px; } }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: ':is(.own):hover', declaration: 'height: 30px', control: '.field' },
    ]);
  });

  it('refuses a height in a media query nested in the rule of the control', () => {
    const source = sfc(
      '<input class="field own" />',
      '.own { @media (width <= 640px) { height: 30px; } }',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '.own', declaration: 'height: 30px', control: '.field' },
    ]);
  });

  it('refuses a height the control is given in its style attribute', () => {
    const source = sfc(
      '<div style="height: 80px"><input class="field" style="width: 200px; min-height: 30px" /></div>',
    );
    expect(typedHeightsOf(source)).toEqual([
      { selector: '<input style>', declaration: 'min-height: 30px', control: '.field' },
    ]);
  });

  it('reads a class a :class gives in a template string, and one it chooses inside it', () => {
    const chosen = sfc("<input :class=\"`own ${on ? 'field' : ''}`\" />", '.own { height: 30px; }');
    expect(typedHeightsOf(chosen)).toEqual([
      { selector: '.own', declaration: 'height: 30px', control: '.field' },
    ]);

    const written = sfc(
      '<button :class="`btn ${on ? \'btn--primary\' : \'\'} tall`"></button><div class="row"></div>',
      '.row { height: 40px; } .tall { height: 40px; }',
    );
    expect(typedHeightsOf(written)).toEqual([
      { selector: '.tall', declaration: 'height: 40px', control: '.btn' },
    ]);
  });

  it('leaves alone a piece of a class a template string only starts or ends', () => {
    const source = sfc(
      '<button class="btn" :class="`tone-${tone} ${size}-wide`"></button><p class="tone-"></p>',
      '.tone- { height: 40px; } .-wide { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone a word a :class only compares or tests', () => {
    const source = sfc(
      `<div :class="{ wide: kind === 'field', tall: is('btn') }"></div><p :class="on && 'btn' ? 'own' : 'other'"></p>`,
      '.wide { height: 80px; } .tall { height: 80px; } .own { height: 80px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone what a control draws before or after itself', () => {
    const source = sfc(
      '<button class="btn own"></button>',
      '.own::after { height: 2px; } .btn::before { height: 2px; } .own:after { height: 2px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone a row that holds a field past a :not()', () => {
    const source = sfc(
      '<div class="row"><input class="field" /></div>',
      '.row:has(:not(.a) .field) { height: 40px; } .row:not(:is(.field, .btn)) { height: 40px; }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });

  it('leaves alone the steps of an animation', () => {
    const source = sfc(
      '<input class="field own" />',
      '@keyframes grow { from { height: 0px; } to { height: 30px; } }',
    );
    expect(typedHeightsOf(source)).toEqual([]);
  });
});

describe('the list of allowed heights', () => {
  const found: FoundInAFile = {
    file: 'components/Tall.vue',
    selector: '.tall',
    declaration: 'height: 48px',
    control: '.field',
  };
  const entry: AllowedHeight = {
    file: 'components/Tall.vue',
    selector: '.tall',
    declaration: 'height: 48px',
    reason: 'Read at a glance.',
  };

  it('names the file, the selector and the value of a height it does not hold', () => {
    expect(unlistedHeights([found], [])).toEqual([
      'components/Tall.vue: ".tall" sets height: 48px on a .field',
    ]);
  });

  it('allows a height it holds', () => {
    expect(unlistedHeights([found], [entry])).toEqual([]);
    expect(staleAllowances([found], [entry])).toEqual([]);
  });

  it('holds one declaration of one rule of one file, and no other', () => {
    expect(unlistedHeights([{ ...found, file: 'components/Other.vue' }], [entry])).toHaveLength(1);
    expect(unlistedHeights([{ ...found, selector: '.taller' }], [entry])).toHaveLength(1);
    expect(unlistedHeights([{ ...found, declaration: 'height: 52px' }], [entry])).toHaveLength(1);
  });

  it('reports an entry that matches nothing', () => {
    expect(staleAllowances([], [entry])).toEqual([
      'components/Tall.vue: ".tall" no longer sets height: 48px on a shared field or button',
    ]);
  });
});

describe('every field and button in the app', () => {
  it('takes its height from a token, but for the listed heights', () => {
    expect(unlistedHeights(typedHeightsOfTheApp(), ALLOWED_HEIGHTS)).toEqual([]);
  });

  it('still types every listed height, each with its reason', () => {
    expect(staleAllowances(typedHeightsOfTheApp(), ALLOWED_HEIGHTS)).toEqual([]);
    for (const { reason } of ALLOWED_HEIGHTS) expect(reason.trim()).not.toBe('');
  });

  it('finds the fields and buttons at all', () => {
    const controls = vueFiles(SRC).flatMap((path) =>
      elementsOf(readFileSync(path, 'utf-8')).filter((element) =>
        sharedControlOf(classesOf(element)),
      ),
    );
    expect(controls.length).toBeGreaterThan(300);
  });
});
