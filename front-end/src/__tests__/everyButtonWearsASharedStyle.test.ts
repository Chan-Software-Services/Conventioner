// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ESLint, type Rule } from 'eslint';
import { OWN_BUTTONS } from '../../eslint/ownButtons.ts';
import { classListsOfButton, type TemplateElement } from '../../eslint/sharedButton.ts';

const ROOT = process.cwd();
const RULE = 'buttons/shared-style';
const LIST = 'eslint-suppressions.json';
const MOST_PLACES_ON_THE_LIST = 61;

const eslint = new ESLint({ cwd: ROOT });

async function refusals(template: string, path = 'src/views/Any.vue'): Promise<string[]> {
  const [result] = await eslint.lintText(`<template>\n  ${template}\n</template>\n`, {
    filePath: resolve(ROOT, path),
  });
  expect(result!.messages.filter((message) => message.fatal)).toEqual([]);
  return result!.messages
    .filter((message) => message.ruleId === RULE)
    .map((message) => message.message);
}

function refusal(classes: string): string {
  return (
    `This button wears no shared style (${classes}): give it \`.btn\` with an intent, ` +
    '`.quiet-sign`, `.link-button`, `.menu-row`, `.tab` or `.add-row`. ' +
    'They are drawn at /dev/components/primitives; ' +
    'docs/implementation/conventions/every-button-wears-a-shared-style.md ' +
    'says when a kind of its own is right.'
  );
}

beforeAll(async () => {
  await refusals('<p>Warm</p>');
}, 60_000);

describe('a button with a look of its own is refused', () => {
  it.each([
    ['no class', '<button type="button">Go</button>', 'no class'],
    ['a class of its own', '<button class="go-button">Go</button>', 'go-button'],
    ['.btn with no intent', '<button class="btn wide">Go</button>', 'btn wide'],
    ['an intent with no .btn', '<button class="btn--primary">Go</button>', 'btn--primary'],
    ['a fixed role', '<div role="button" class="go">Go</div>', 'go'],
    ['a bound role', `<div :role="opens ? 'button' : undefined" class="go">Go</div>`, 'go'],
    ['an input of type button', '<input type="button" />', 'no class'],
    ['an input of type submit', '<input type="submit" />', 'no class'],
    ['an input of type reset', '<input type="reset" />', 'no class'],
    ['an input of type image', '<input type="image" alt="Go" />', 'no class'],
    ['an input of a bound type', `<input :type="sends ? 'submit' : 'text'" />`, 'no class'],
    [
      'a component drawn as a button on a branch',
      `<component :is="opens ? 'button' : 'div'" class="go">Go</component>`,
      'go',
    ],
    ['a component drawn as a button', '<component is="button">Go</component>', 'no class'],
  ])('refuses %s', async (_what, template, classes) => {
    expect(await refusals(template)).toEqual([refusal(classes)]);
  });

  it.each([
    [`<button :class="on ? 'btn btn--primary' : 'btn'">Go</button>`, 'btn'],
    [`<button class="btn" :class="on && 'btn--primary'">Go</button>`, 'btn'],
    [
      `<button class="btn" :class="[on ? 'btn--primary' : 'plain', 'wide']">Go</button>`,
      'btn plain wide',
    ],
  ])('refuses when one branch is bare: %s', async (template, classes) => {
    expect(await refusals(template)).toEqual([refusal(classes)]);
  });

  it.each([
    ['<button :class="look">Go</button>', 'no class'],
    [`<button class="btn" :class="{ 'btn--primary': on }">Go</button>`, 'btn'],
    ['<button class="btn" :class="`btn--${intent}`">Go</button>', 'btn'],
    [`<button class="btn" :class="look ?? 'btn--primary'">Go</button>`, 'btn'],
    [`<button class="btn" :class="look || 'btn--primary'">Go</button>`, 'btn'],
    [`<button class="btn" :class="[...looks]">Go</button>`, 'btn'],
  ])('refuses a class it cannot read: %s', async (template, classes) => {
    expect(await refusals(template)).toEqual([refusal(classes)]);
  });
});

describe('a button in a shared style is let through', () => {
  it.each([
    ['btn btn--primary'],
    ['btn btn--secondary'],
    ['btn btn--destructive'],
    ['quiet-sign'],
    ['link-button'],
    ['menu-row'],
    ['tab'],
    ['add-row'],
  ])('lets %s through, beside a class of the screen', async (style) => {
    expect(await refusals(`<button class="${style} here">Go</button>`)).toEqual([]);
  });

  it.each([
    [`<button class="btn" :class="on ? 'btn--primary' : 'btn--secondary'">Go</button>`],
    [`<button :class="['btn', on ? 'btn--primary' : 'btn--secondary', { here: on }]">Go</button>`],
    ['<button :class="`btn btn--primary`">Go</button>'],
    [`<button :class="('tab' as string)">Go</button>`],
    [`<button :class="('tab' satisfies string)">Go</button>`],
    [`<button :class="'tab'!">Go</button>`],
  ])('lets a style on every branch through: %s', async (template) => {
    const [result] = await eslint.lintText(
      `<script setup lang="ts">\ndefineProps<{ on: boolean }>();\n</script>\n\n<template>\n  ${template}\n</template>\n`,
      { filePath: resolve(ROOT, 'src/views/Any.vue') },
    );
    expect(result!.messages.filter((message) => message.fatal || message.ruleId === RULE)).toEqual(
      [],
    );
  });

  it.each([
    ['<a href="/x" class="own">Go</a>'],
    ['<input type="text" class="own" />'],
    ['<input :type="kind" />'],
    ['<div role="tab" class="own">Go</div>'],
    ['<component :is="look" class="own" />'],
  ])('leaves what is no button alone: %s', async (template) => {
    expect(await refusals(template)).toEqual([]);
  });

  it.each([['src/dev/library/Any.vue'], ['src/__tests__/Any.vue']])(
    'leaves %s alone',
    async (path) => {
      expect(await refusals('<button class="own">Go</button>', path)).toEqual([]);
    },
  );
});

const WEARERS: Record<string, Record<string, number>> = {
  'src/components/HistorySection.vue': { 'section-toggle': 1 },
  'src/components/MarketSummaryCard.vue': { 'summary-card-open': 1 },
  'src/components/ResultFilterBar.vue': { 'filter-chip': 2 },
  'src/components/ResultSeat.vue': { 'seat-button': 1 },
  'src/components/StepHeader.vue': { 'step-button': 1 },
  'src/components/VendorNameButton.vue': { 'vendor-name-button': 1 },
  'src/components/application/ApplicationsAll.vue': { 'all-row-button': 1 },
  'src/components/elements/ElementMarketDates.vue': { 'calendar-day': 1, 'dates-month-name': 1 },
  'src/components/layout/LayoutMapTable.vue': { 'layout-table': 1, 'layout-table__half': 1 },
  'src/components/layout/LayoutPanelSections.vue': { 'sections-swatch-button': 2 },
  'src/components/publicmap/PublicMapVendors.vue': { 'public-map-vendors__vendor': 1 },
  'src/views/MarketsView.vue': { 'previously-opened': 1 },
  'src/views/PaymentsView.vue': { 'payments-row-open': 1, 'payments-sort': 1 },
  'src/views/ResultView.vue': { 'count-badge': 1 },
  'src/views/VendorsView.vue': { 'vendor-row-button': 1 },
};

const namedKinds = Object.entries(OWN_BUTTONS).flatMap(([file, kinds]) =>
  Object.entries(kinds).map(([name, reason]) => ({ file, name, reason })),
);

const countingButtons: Rule.RuleModule = {
  meta: { type: 'suggestion', schema: [], messages: { lists: '{{ lists }}' } },
  create(context) {
    const services = context.sourceCode.parserServices as {
      defineTemplateBodyVisitor: (
        visitor: Record<string, (element: TemplateElement) => void>,
      ) => Rule.RuleListener;
    };
    return services.defineTemplateBodyVisitor({
      VElement(element) {
        const lists = classListsOfButton(element);
        if (!lists) return;
        context.report({
          loc: element.startTag.loc,
          messageId: 'lists',
          data: { lists: JSON.stringify(lists) },
        });
      },
    });
  },
};

async function wearersOfNamedKinds(): Promise<Record<string, Record<string, number>>> {
  const counting = new ESLint({
    cwd: ROOT,
    overrideConfig: {
      files: ['src/**/*.vue'],
      plugins: { counting: { rules: { buttons: countingButtons } } },
      rules: { 'counting/buttons': 'error' },
    },
  });
  const found: Record<string, Record<string, number>> = {};
  for (const [file, kinds] of Object.entries(OWN_BUTTONS)) {
    const [result] = await counting.lintText(readFileSync(resolve(ROOT, file), 'utf8'), {
      filePath: resolve(ROOT, file),
    });
    const buttons = result!.messages
      .filter((message) => message.ruleId === 'counting/buttons')
      .map((message) => (JSON.parse(message.message) as string[][]).flat());
    found[file] = Object.fromEntries(
      Object.keys(kinds).map((name) => [
        name,
        buttons.filter((classes) => classes.includes(name)).length,
      ]),
    );
  }
  return found;
}

describe('a kind of its own is named for its file', () => {
  it('names 18 classes, each with a reason', () => {
    expect(namedKinds).toHaveLength(18);
    expect(namedKinds.filter(({ reason }) => !reason.trim())).toEqual([]);
  });

  it.each(namedKinds)('lets $name through in $file', async ({ file, name }) => {
    expect(await refusals(`<button class="${name}">Go</button>`, file)).toEqual([]);
  });

  it.each(namedKinds)('refuses $name in another file', async ({ name }) => {
    expect(await refusals(`<button class="${name}">Go</button>`)).toEqual([refusal(name)]);
  });

  it('has each file it names', () => {
    expect(Object.keys(OWN_BUTTONS).filter((file) => !existsSync(resolve(ROOT, file)))).toEqual([]);
  });

  it('each class is on a button of its file, and on as many as are counted here', async () => {
    expect(await wearersOfNamedKinds()).toEqual(WEARERS);
  }, 60_000);
});

type Suppressions = Record<string, Record<string, { count: number }>>;

describe('the list of the places that stand only gets shorter', () => {
  const list = JSON.parse(readFileSync(resolve(ROOT, LIST), 'utf8')) as Suppressions;

  it('holds this rule alone', () => {
    const rules = new Set(Object.values(list).flatMap((entry) => Object.keys(entry)));
    expect([...rules]).toEqual([RULE]);
  });

  it('each file on it exists', () => {
    expect(Object.keys(list).filter((file) => !existsSync(resolve(ROOT, file)))).toEqual([]);
  });

  it(`holds at most ${MOST_PLACES_ON_THE_LIST} places`, () => {
    const places = Object.values(list).reduce((total, entry) => total + entry[RULE]!.count, 0);
    expect(places).toBeLessThanOrEqual(MOST_PLACES_ON_THE_LIST);
  });

  describe('counted with every comment in the files ignored', () => {
    const deafToComments = new ESLint({
      cwd: ROOT,
      allowInlineConfig: false,
      ruleFilter: ({ ruleId }) => ruleId === RULE,
    });

    function placesByFile(results: ESLint.LintResult[]): Record<string, number> {
      expect(results.flatMap(({ messages }) => messages.filter(({ fatal }) => fatal))).toEqual([]);
      return Object.fromEntries(
        results
          .map(({ filePath, messages }) => [
            relative(ROOT, filePath).split(sep).join('/'),
            messages.filter(({ ruleId }) => ruleId === RULE).length,
          ])
          .filter(([, places]) => places !== 0),
      );
    }

    const BARE = '<template>\n  <button>Go</button>\n</template>\n';

    it.each([
      [
        'a disable in the template',
        BARE.replace('<button', `<!-- eslint-disable ${RULE} --><button`),
      ],
      ['a disable of every rule', BARE.replace('<button', '<!-- eslint-disable --><button')],
      ['a rule set to off', `<script setup>\n/* eslint ${RULE}: "off" */\n</script>\n${BARE}`],
      ['a rule set to 0', `<script setup>\n/* eslint "${RULE}": [0] */\n</script>\n${BARE}`],
    ])('counts a button hidden by %s', async (_, source) => {
      const filePath = resolve(ROOT, 'src/views/Any.vue');
      const [asWritten] = await eslint.lintText(source, { filePath });
      expect(asWritten!.messages.filter(({ ruleId }) => ruleId === RULE)).toEqual([]);
      const counted = await deafToComments.lintText(source, { filePath });
      expect(placesByFile(counted)).toEqual({ 'src/views/Any.vue': 1 });
    });

    it('is what stands in src, so no comment hides a button', async () => {
      const standing = placesByFile(await deafToComments.lintFiles('src/**/*.vue'));
      const listed = Object.entries(list).map(([file, entry]) => [file, entry[RULE]!.count]);
      expect(standing).toEqual(Object.fromEntries(listed));
    }, 180_000);
  });

  describe('on the command line', () => {
    const folder = mkdtempSync(join(tmpdir(), 'shared-button-'));
    afterAll(() => rmSync(folder, { recursive: true }));

    function exitWithCountOffBy(extra: number) {
      const [file, entry] = Object.entries(list)[0]!;
      const suppressions = join(folder, `off-by-${extra}.json`);
      const count = entry[RULE]!.count + extra;
      writeFileSync(suppressions, JSON.stringify({ [file]: { [RULE]: { count } } }));
      const run = spawnSync(
        resolve(ROOT, 'node_modules/.bin/eslint'),
        [file, '--max-warnings', '0', '--suppressions-location', suppressions],
        { cwd: ROOT, encoding: 'utf8' },
      );
      return { status: run.status, output: run.stdout + run.stderr };
    }

    it('passes a file whose places are all on the list', () => {
      expect(exitWithCountOffBy(0)).toEqual({ status: 0, output: '' });
    }, 120_000);

    it('fails when the list counts one more than stands', () => {
      const { status, output } = exitWithCountOffBy(1);
      expect(status).toBe(2);
      expect(output).toContain('--prune-suppressions');
    }, 120_000);
  });
});
