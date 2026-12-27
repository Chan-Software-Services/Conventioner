// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { resolve as resolvePath } from 'node:path';
import stylelint from 'stylelint';

const RULE = 'declaration-property-value-allowed-list';
const VIEW = 'src/views/LoginView.vue';
const COMPONENT = 'src/components/layout/LayoutEditor.vue';

async function findings(file: string, declaration: string) {
  const { results } = await stylelint.lint({
    code: `<template><p /></template>\n<style scoped>\n.x {\n  ${declaration};\n}\n</style>\n`,
    codeFilename: resolvePath(process.cwd(), file),
    configFile: resolvePath(process.cwd(), 'stylelint.config.js'),
  });
  return results[0].warnings;
}

beforeAll(() => findings(VIEW, 'color: inherit'), 60_000);

async function spacingFindings(file: string, declaration: string) {
  return (await findings(file, declaration)).filter((w) => w.rule === RULE);
}

describe('margins, paddings and gaps keep to the spacing scale', () => {
  it.each([
    'margin: 0',
    'margin: 0 auto',
    'padding: var(--space-2) var(--space-4)',
    'padding: var(--space-hairline) var(--space-2)',
    'margin-top: var(--space-12)',
    'padding-inline: var(--space-6)',
    'gap: var(--card-grid-gap)',
    'row-gap: var(--space-1)',
    'column-gap: var(--space-3)',
    'margin-top: var(--banner-h)',
    'margin: 0 0 0 calc(-1 * var(--space-2))',
    'padding-bottom: calc(var(--space-12) + var(--space-12))',
    'margin-top: calc(var(--banner-h) + var(--space-4))',
    'padding-left: var(--space-6) !important',
    'margin: inherit',
    'padding: initial',
    'gap: unset',
    'margin-top: revert',
    'padding-bottom: env(safe-area-inset-bottom)',
    'padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom))',
    'padding-left: max(var(--space-4), env(safe-area-inset-left))',
    'padding: 0 max(var(--space-4), env(safe-area-inset-right, 0))',
    'margin-top: min(var(--space-8), var(--space-12))',
    'gap: clamp(var(--space-2), var(--space-4), var(--space-6))',
    'padding-top: 56.25%',
  ])('allows %s', async (declaration) => {
    expect(await spacingFindings(VIEW, declaration)).toEqual([]);
  });

  it.each([
    'padding: 10px',
    'padding: 8px',
    'margin: 0px',
    'margin-bottom: 1rem',
    'margin-bottom: -1px',
    'gap: 6px var(--space-2)',
    'column-gap: 20px',
    'padding: var(--space-5)',
    'margin: calc(100% - 8px)',
    'padding: calc(var(--space-1) * 1.5)',
    'margin: calc(0.5 * var(--space-1))',
    'gap: calc(var(--space-2) + 3)',
    'margin-top: calc(2 * var(--space-12))',
    'margin: calc(-2 * var(--space-2))',
    'padding: auto',
    'padding-left: auto',
    'gap: auto',
    'row-gap: auto',
    'margin: 0auto',
    'padding: var(--space-2)var(--space-4)',
    'margin: 0 inherit',
    'margin-top: 10%',
    'gap: 5%',
    'padding-top: env(keyboard-inset-height)',
    'padding-left: max(var(--space-4), 10px)',
  ])('refuses %s', async (declaration) => {
    expect(await spacingFindings(VIEW, declaration)).toHaveLength(1);
  });

  it.each([VIEW, COMPONENT])('names the tokens when it refuses a value in %s', async (file) => {
    const [finding] = await spacingFindings(file, 'padding: 10px');

    expect(finding.text).toContain('--space-*');
  });

  it('refuses a spacing value as an error in every file', async () => {
    for (const file of [VIEW, COMPONENT]) {
      const severities = (await findings(file, 'padding: 10px')).map((w) => w.severity);

      expect(severities).toEqual(['error']);
    }
  });

  it.each([
    [
      'with no reason',
      `/* stylelint-disable-next-line ${RULE} */\n  padding: 10px`,
      '--report-descriptionless-disables',
    ],
    [
      'with nothing to disable',
      `/* stylelint-disable-next-line ${RULE} -- a reason */\n  padding: var(--space-2)`,
      '--report-needless-disables',
    ],
  ])('refuses a disable %s', async (_case, declaration, report) => {
    const reported = (await findings(COMPONENT, declaration)).map((w) => [w.rule, w.severity]);

    expect(reported).toEqual([[report, 'error']]);
  });

  it('lets a disable with its reason and a value to disable go by', async () => {
    const declaration = `/* stylelint-disable-next-line ${RULE} -- a reason */\n  padding: 10px`;

    expect(await findings(COMPONENT, declaration)).toEqual([]);
  });
});
