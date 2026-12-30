import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse as parseSfc } from 'vue/compiler-sfc';
import { elementsOf, sourceFiles } from './helpers/componentSources';

const SRC = resolvePath(process.cwd(), 'src');
const GREEN = /--mm-green(?:-hover|-pressed)?(?![\w-])/;
const RED = /--mm-red(?![\w-])/;

const SAYS_GOOD: Record<string, { why: string; rules: string[] }> = {
  'components/AppBar.vue': {
    why: 'its own green outside a market’s workspace, where an organization’s colour is not the bar’s',
    rules: ['.app-bar-outside-market'],
  },
  'components/BarLedger.vue': { why: 'a chart', rules: ['.bar-ledger-bar > span'] },
  'components/DiscordRoleReport.vue': {
    why: 'a green text button',
    rules: ['.role-report-open'],
  },
  'components/ExportVendorsForm.vue': { why: 'a figure', rules: ['.export-cart__summary'] },
  'components/HistoryEntries.vue': {
    why: 'green text buttons',
    rules: ['.history-toggle', '.history-vendor'],
  },
  'components/SignInMessage.vue': { why: 'success words', rules: ['.sign-in-notice--success'] },
  'components/VendorDateCard.vue': {
    why: "the date on a vendor's day",
    rules: ['.vendor-date-card-date'],
  },
  'components/VendorPaymentTab.vue': { why: 'a figure', rules: ['.payment-heading'] },
  'components/application/ApplicationMonitor.vue': {
    why: 'a green text button',
    rules: ['.decided-open'],
  },
  'components/application/EssentialFieldsPanel.vue': {
    why: 'the essential-questions panel',
    rules: [
      '.essential-badge',
      '.essential-chip',
      '.essential-chip-rank',
      '.essential-item',
      '.essential-panel',
    ],
  },
  'components/application/PublishResults.vue': {
    why: 'the published status',
    rules: ['.publish-status-dot'],
  },
  'components/charts/ColumnChart.vue': { why: 'a chart', rules: ['.column-chart-column'] },
  'components/charts/MeterBar.vue': { why: 'a meter', rules: ['.meter-bar-within'] },
  'components/market/MarketFormTab.vue': { why: 'success words', rules: ['.save-status.success'] },
  'components/market/PlanSaveStatus.vue': {
    why: 'success words',
    rules: ['.plan-save-status--saved'],
  },
  'components/vendorPage/VendorStatus.vue': {
    why: 'the "You have a table" card',
    rules: ['.status-card--table'],
  },
  'dev/library/entries/SummariesEntry.vue': {
    why: 'a green text button',
    rules: ['.library-reviewed-open'],
  },
  'views/CsvImportView.vue': {
    why: "the import's tints",
    rules: ['.import-restored', '.ledger-group-row', '.rail-unasked'],
  },
  'views/LoginView.vue': { why: 'success words', rules: ['.success-message'] },
  'views/PaymentsView.vue': { why: 'a summary figure', rules: ['.payments-summary-strong'] },
  'views/ResultView.vue': {
    why: 'the Assigned count and badge',
    rules: ['.count-badge--assigned', '.count-badge--assigned:hover:not(:disabled)'],
  },
  'views/VendorsView.vue': { why: 'a summary figure', rules: ['.summary-strong'] },
};

const SAYS_GOOD_IN_SCRIPT: Record<string, { why: string; lines: string[] }> = {
  'utils/applicantStats.ts': {
    why: "the approved part of a chart's bar",
    lines: ["reviewer_approved: '--mm-green',"],
  },
};

function stylesOf(file: string): postcss.Root[] {
  return parseSfc(readFileSync(join(SRC, file), 'utf8')).descriptor.styles.map((style) =>
    postcss.parse(style.content),
  );
}

function rulesNaming(colour: RegExp, file: string): string[] {
  const selectors = new Set<string>();
  for (const root of stylesOf(file)) {
    root.walkDecls((decl) => {
      if (colour.test(decl.value)) selectors.add((decl.parent as postcss.Rule).selector);
    });
  }
  return [...selectors].sort();
}

function markupAndScriptOf(file: string): string {
  const { template, script, scriptSetup } = parseSfc(
    readFileSync(join(SRC, file), 'utf8'),
  ).descriptor;
  return [template, script, scriptSetup].map((block) => block?.content ?? '').join('\n');
}

const naming = sourceFiles(SRC, ['.vue', '.ts'])
  .filter((file) => GREEN.test(readFileSync(file, 'utf8')))
  .map((file) => relative(SRC, file))
  .filter((file) => !file.startsWith('__tests__/'))
  .sort();

describe('the green', () => {
  it('is named outside the style sheets only by the files listed here', () => {
    expect(naming).toEqual([...Object.keys(SAYS_GOOD), ...Object.keys(SAYS_GOOD_IN_SCRIPT)].sort());
  });

  it.each(Object.entries(SAYS_GOOD).map(([file, { why, rules }]) => ({ file, why, rules })))(
    'in $file says $why and nothing else',
    ({ file, rules }) => {
      expect(rulesNaming(GREEN, file)).toEqual(rules);
      expect(markupAndScriptOf(file)).not.toMatch(GREEN);
    },
  );

  it.each(
    Object.entries(SAYS_GOOD_IN_SCRIPT).map(([file, { why, lines }]) => ({ file, why, lines })),
  )('in $file says $why and nothing else', ({ file, lines }) => {
    const source = readFileSync(join(SRC, file), 'utf8').split('\n');
    expect(source.filter((line) => GREEN.test(line)).map((line) => line.trim())).toEqual(lines);
  });
});

function drawnBy(file: string, selector: string): Record<string, string> {
  const drawn: Record<string, string> = {};
  for (const root of stylesOf(file)) {
    root.walkRules((rule) => {
      if (rule.parent?.type !== 'root' || !rule.selectors.includes(selector)) return;
      rule.walkDecls((decl) => {
        drawn[decl.prop] = decl.value;
      });
    });
  }
  return drawn;
}

type Drawn = [what: string, file: string, selector: string, drawn: Record<string, string>];

const BRAND_BUTTON = {
  '--focus-border': 'var(--brand-focus)',
  background: 'var(--brand-fill)',
  color: 'var(--brand-ink)',
  border: '1px solid var(--brand-edge)',
};
const BRAND_DOT = { background: 'var(--brand-fill)', 'border-color': 'var(--brand-line)' };
const MARKED_EDGE = { 'border-color': 'var(--mark)' };

describe('a brand use', () => {
  it.each<Drawn>([
    [
      "the form builder's add button",
      'components/application/FormBuilder.vue',
      '.add-field-btn',
      BRAND_BUTTON,
    ],
    [
      'the add button under the pointer',
      'components/application/FormBuilder.vue',
      '.add-field-btn:hover',
      { background: 'var(--brand-fill-hover)' },
    ],
    [
      'the add button pressed',
      'components/application/FormBuilder.vue',
      '.add-field-btn:active',
      { background: 'var(--brand-fill-pressed)' },
    ],
    [
      'the publish button',
      'components/application/PublishResults.vue',
      '.publish-button',
      BRAND_BUTTON,
    ],
    [
      'the publish button under the pointer',
      'components/application/PublishResults.vue',
      '.publish-button:hover:not(:disabled)',
      { background: 'var(--brand-fill-hover)' },
    ],
    [
      'the publish button pressed',
      'components/application/PublishResults.vue',
      '.publish-button:active:not(:disabled)',
      { background: 'var(--brand-fill-pressed)' },
    ],
    [
      "the vendor drawer's current tab",
      'components/VendorDrawer.vue',
      '.detail-tab--current',
      { 'border-bottom-color': 'var(--brand-sign)' },
    ],
    [
      "the pages menu's current page",
      'components/MarketPages.vue',
      '.current-dot',
      { background: 'var(--brand-sign)' },
    ],
    ['a phase passed', 'components/PhaseRail.vue', '.phase-step--done .phase-step-dot', BRAND_DOT],
    [
      'the current phase',
      'components/PhaseRail.vue',
      '.phase-step--current .phase-step-dot',
      BRAND_DOT,
    ],
    [
      "the current phase's name",
      'components/PhaseRail.vue',
      '.phase-step--current',
      { color: 'var(--brand-words)' },
    ],
    [
      "the current step's number",
      'components/StepHeader.vue',
      '.step-button--current .step-number',
      { ...BRAND_DOT, color: 'var(--brand-ink)' },
    ],
    [
      'a chosen day',
      'components/elements/ElementMarketDates.vue',
      '.calendar-day.chosen',
      {
        ...BRAND_DOT,
        '--focus-border': 'var(--brand-focus)',
        color: 'var(--brand-ink)',
        'font-weight': '600',
      },
    ],
    ['New market', 'views/MarketsView.vue', '.new-market-button', BRAND_BUTTON],
    [
      'New market under the pointer',
      'views/MarketsView.vue',
      '.new-market-button:hover',
      { background: 'var(--brand-fill-hover)' },
    ],
    [
      'New market pressed',
      'views/MarketsView.vue',
      '.new-market-button:active',
      { background: 'var(--brand-fill-pressed)' },
    ],
    ['New organization', 'views/OrganizationsView.vue', '.new-button', BRAND_BUTTON],
    [
      'New organization under the pointer',
      'views/OrganizationsView.vue',
      '.new-button:hover',
      { background: 'var(--brand-fill-hover)' },
    ],
    [
      'New organization pressed',
      'views/OrganizationsView.vue',
      '.new-button:active',
      { background: 'var(--brand-fill-pressed)' },
    ],
    [
      "the import's main button",
      'views/CsvImportView.vue',
      '.button-primary',
      {
        '--focus-border': 'var(--brand-focus)',
        background: 'var(--brand-fill)',
        color: 'var(--brand-ink)',
        'border-color': 'var(--brand-edge)',
      },
    ],
    [
      "the import's main button under the pointer",
      'views/CsvImportView.vue',
      '.button-primary:hover:not(:disabled)',
      { background: 'var(--brand-fill-hover)' },
    ],
    [
      "the import's main button pressed",
      'views/CsvImportView.vue',
      '.button-primary:active:not(:disabled)',
      { background: 'var(--brand-fill-pressed)' },
    ],
  ])('draws %s by the brand', (_what, file, selector, drawn) => {
    expect(drawnBy(file, selector)).toMatchObject(drawn);
  });
});

describe('the phase rail', () => {
  it.each<Drawn>([
    [
      'its ground and bottom line',
      'components/PhaseRail.vue',
      '.phase-rail',
      {
        background: 'var(--look-ground)',
        'border-bottom': '1px solid var(--look-ground-line)',
      },
    ],
    [
      'a phase not reached',
      'components/PhaseRail.vue',
      '.phase-step',
      { color: 'var(--look-ground-quiet)' },
    ],
    [
      'a phase struck out',
      'components/PhaseRail.vue',
      '.phase-step--frozen',
      { color: 'var(--look-ground-quiet)' },
    ],
  ])('draws %s by the ground of the look', (_what, file, selector, drawn) => {
    expect(drawnBy(file, selector)).toMatchObject(drawn);
  });
});

describe('a mark', () => {
  it.each<Drawn>([
    [
      "a menu's tick",
      'components/RowMenu.vue',
      '.row-menu-tick--on',
      { ...MARKED_EDGE, background: 'var(--mark)' },
    ],
    [
      "a ranked choice's number",
      'components/application/RankedChoiceInput.vue',
      '.ranked-position',
      { background: 'var(--mark)' },
    ],
    [
      'the first choice',
      'components/application/RankedChoiceInput.vue',
      '.ranked-first-badge',
      { color: 'var(--mark)', border: '1px solid var(--mark)' },
    ],
    [
      "a ranked choice's button under the pointer",
      'components/application/RankedChoiceInput.vue',
      '.ranked-btn:hover:not(:disabled)',
      { ...MARKED_EDGE, color: 'var(--mark)' },
    ],
    [
      'a marked highlight',
      'components/application/ReviewHighlights.vue',
      '.highlight-choice.marked',
      MARKED_EDGE,
    ],
    [
      'an answer that meets its condition',
      'components/application/ChoiceConditions.vue',
      '.condition-answer.meets',
      MARKED_EDGE,
    ],
    [
      'the row a link names',
      'components/application/ApplicationMonitor.vue',
      '.decided-row.named',
      MARKED_EDGE,
    ],
    [
      'an essential answer chosen',
      'components/application/EssentialApplicationFields.vue',
      '.essential-choice.checked',
      MARKED_EDGE,
    ],
    [
      'a hovered application',
      'components/application/ApplicationsAll.vue',
      '.all-row:hover',
      MARKED_EDGE,
    ],
    [
      'a ticked application',
      'components/application/ApplicationsAll.vue',
      '.all-row-picked',
      { ...MARKED_EDGE, background: 'var(--on-fill)' },
    ],
    [
      'the bar of selected applications',
      'components/application/ApplicationsAll.vue',
      '.all-selection',
      { border: '1px solid var(--mark)', background: 'var(--on-fill)' },
    ],
    ['a hovered filter', 'components/ResultFilterBar.vue', '.filter-chip:hover', MARKED_EDGE],
    [
      'a hovered upload',
      'components/FileDropZone.vue',
      '.file-drop-zone:hover',
      { ...MARKED_EDGE, background: 'var(--on-fill-hover)' },
    ],
    [
      'an upload with a file over it',
      'components/FileDropZone.vue',
      ".file-drop-zone[data-dragging='true']",
      { ...MARKED_EDGE, background: 'var(--on-fill-hover)' },
    ],
    [
      "a hovered month's arrow",
      'components/elements/ElementMarketDates.vue',
      '.calendar-step:hover',
      MARKED_EDGE,
    ],
    [
      "the address's hovered button",
      'components/PhaseRail.vue',
      '.url-chip-copy:hover',
      MARKED_EDGE,
    ],
    [
      "a spinner's turning part",
      'components/layout/FloorplanUploader.vue',
      '.progress-spinner',
      { 'border-top-color': 'var(--mark)' },
    ],
    ['a hovered market', 'views/MarketsView.vue', '.previously-opened:hover', MARKED_EDGE],
    ['a hovered vendor', 'views/VendorsView.vue', '.vendor-row-button:hover', MARKED_EDGE],
    [
      "the open payment's row",
      'views/PaymentsView.vue',
      '.payments-row--open',
      { background: 'var(--on-fill)', outline: '1px solid var(--mark)' },
    ],
    [
      "the open payment's row under the pointer",
      'views/PaymentsView.vue',
      '.payments-row--open:hover',
      { background: 'var(--on-fill-hover)' },
    ],
    [
      "the vendor list's spinner",
      'views/VendorsView.vue',
      '.spinner',
      { 'border-top-color': 'var(--mark)' },
    ],
  ])('draws %s in grey', (_what, file, selector, drawn) => {
    expect(drawnBy(file, selector)).toMatchObject(drawn);
  });
});

describe('a layout tool that is on', () => {
  it('is drawn by the rule every button that is on shares, and by none of its own', () => {
    const ownRules: string[] = [];
    for (const root of stylesOf('components/layout/LayoutEditor.vue')) {
      root.walkRules((rule) => {
        ownRules.push(
          ...rule.selectors.filter(
            (selector) => selector.includes('.layout-tool') && selector.includes('aria-pressed'),
          ),
        );
      });
    }
    expect(ownRules).toEqual([".layout-tool[aria-pressed='true'] .layout-tool__key"]);
  });

  it('draws its key in the ink of its words, which reads on every ground the button takes', () => {
    expect(
      drawnBy(
        'components/layout/LayoutEditor.vue',
        ".layout-tool[aria-pressed='true'] .layout-tool__key",
      ),
    ).toMatchObject({ color: 'inherit' });
  });
});

describe('red', () => {
  it.each([
    { file: 'components/RowMenu.vue', says: 'nothing', rules: [] },
    { file: 'components/PhaseRail.vue', says: 'what failed', rules: ['.phase-rail-error'] },
    {
      file: 'components/application/FormBuilder.vue',
      says: 'what is required',
      rules: ['.required-badge'],
    },
    {
      file: 'components/market/MarketFormTab.vue',
      says: 'what failed',
      rules: ['.form-load-error-banner', '.review-setup-error', '.save-status.error'],
    },
  ])('says $says in $file, never an action', ({ file, rules }) => {
    expect(rulesNaming(RED, file)).toEqual(rules);
  });

  it.each([
    ["a question's Remove", 'components/application/FormBuilder.vue', 'remove-field'],
    ["the form's retry", 'components/market/MarketFormTab.vue', 'retry'],
  ])('is not on %s, a plain compact button', (_what, file, name) => {
    const button = elementsOf(readFileSync(join(SRC, file), 'utf8')).find((element) =>
      element.props?.some(
        (prop) =>
          prop.name === 'data-testid' && prop.value?.content === `form-builder-${name}-button`,
      ),
    );
    const classes = button?.props?.find((prop) => prop.name === 'class')?.value?.content ?? '';
    expect(classes.split(' ')).toEqual(
      expect.arrayContaining(['btn', 'btn--secondary', 'btn--compact']),
    );
  });
});
