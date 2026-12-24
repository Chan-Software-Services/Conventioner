import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse } from 'vue/compiler-sfc';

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
const NUMBER_WITH_A_UNIT = /(?<![\w-])\d*\.?\d+[a-z]+/i;
const SHARED_CONTROL_IN_A_SUBJECT = /\.(field|btn)(?:--[\w-]+)?(?![\w-])/;
const TEXT_AREA_IN_A_SUBJECT = /\.field--textarea(?![\w-])/;
const QUOTED = /'([^']*)'|"([^"]*)"|`([^`]*)`/g;
const OBJECT_KEY = /[{,]\s*([A-Za-z_][\w-]*)\s*:/g;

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

function classesOf(element: TemplateNode): string[] {
  const written =
    element.props
      ?.find((prop) => prop.name === 'class')
      ?.value?.content.split(/\s+/)
      .filter(Boolean) ?? [];
  const binding =
    element.props?.find((prop) => prop.name === 'bind' && prop.arg?.content === 'class')?.exp?.loc
      .source ?? '';
  const quoted = [...binding.matchAll(QUOTED)].flatMap((match) =>
    (match[1] ?? match[2] ?? match[3]).split(/\s+/).filter(Boolean),
  );
  const keys = [...binding.matchAll(OBJECT_KEY)].map((match) => match[1]);
  return [...written, ...quoted, ...keys];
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
      if (!/^(?:field|btn)(?:--|$)/.test(name)) beside.set(name, control);
    }
  }
  return beside;
}

function subjectOf(selector: string): string {
  return (
    selector
      .replace(/\[[^\]]*\]/g, '')
      .replace(/:(?:not|has)\([^)]*\)/g, '')
      .replace(/:(?:deep|slotted|global)\(([^)]*)\)/g, ' $1')
      .trim()
      .split(/[\s>+~]+/)
      .pop() ?? ''
  );
}

function controlReachedBy(selector: string, beside: Map<string, string>): string | null {
  const subject = subjectOf(selector);
  if (TEXT_AREA_IN_A_SUBJECT.test(subject)) return null;
  const named = subject.match(SHARED_CONTROL_IN_A_SUBJECT);
  if (named) return `.${named[1]}`;
  for (const [name, control] of beside) {
    if (new RegExp(`\\.${name}(?![\\w-])`).test(subject)) return control;
  }
  return null;
}

function typedHeightsOf(source: string): Finding[] {
  const beside = classesBesideASharedControl(source);
  const findings: Finding[] = [];
  for (const style of parse(source).descriptor.styles) {
    postcss.parse(style.content).walkRules((rule) => {
      const typed = rule.nodes.flatMap((node) =>
        node.type === 'decl' &&
        HEIGHT_PROPERTY.test(node.prop) &&
        NUMBER_WITH_A_UNIT.test(node.value)
          ? [`${node.prop}: ${node.value}`]
          : [],
      );
      if (!typed.length) return;
      for (const selector of rule.selectors) {
        const control = controlReachedBy(selector, beside);
        if (control)
          findings.push(...typed.map((declaration) => ({ selector, declaration, control })));
      }
    });
  }
  return findings;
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
