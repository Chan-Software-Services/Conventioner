// @vitest-environment node
/**
 * The design tokens' lint rules: colour, border radius, box shadow and font size.
 *
 * `spacingScale.test.ts` holds a margin, a padding and a gap to the `--space-*` tokens. These rules
 * hold the rest of what `base.css` names the same way: a colour, a corner, a shadow and a type size
 * each take a token, and a `var(--...)` names a property something defines. The test runs the real
 * `stylelint.config.js` through Stylelint, so what it allows and refuses is asserted against the
 * file `npm run lint:css` reads.
 */
import { describe, expect, it } from 'vitest';
import { resolve as resolvePath } from 'node:path';
import stylelint from 'stylelint';

const VIEW = 'src/views/LoginView.vue';
const COMPONENT = 'src/components/layout/LayoutEditor.vue';
const ALLOWED_LIST = 'declaration-property-value-allowed-list';
const UNKNOWN_PROPERTY = 'csstools/value-no-unknown-custom-properties';

async function findings(file: string, declaration: string, selector = '.x') {
  const { results } = await stylelint.lint({
    code: `<template><p /></template>\n<style scoped>\n${selector} {\n  ${declaration};\n}\n</style>\n`,
    codeFilename: resolvePath(process.cwd(), file),
    configFile: resolvePath(process.cwd(), 'stylelint.config.js'),
  });
  return results[0].warnings;
}

async function ruleFindings(declaration: string, rule: string, file = VIEW) {
  return (await findings(file, declaration)).filter((w) => w.rule === rule);
}

describe('a colour is a token', () => {
  it.each([
    'color: var(--mm-black)',
    'background-color: var(--mm-chip-positive)',
    'background: var(--mm-beige)',
    'background: none',
    'background: transparent',
    'background: currentColor',
    'background: linear-gradient(to bottom, var(--scroll-box-shade), transparent)',
    'background-image: linear-gradient(to left, var(--mm-green), var(--mm-blue))',
    'background-color: color-mix(in srgb, var(--mm-text-muted-on-dark) 20%, transparent)',
    'border: 1px solid var(--mm-border)',
    'border: 1.5px solid',
    'border: 2px dashed var(--mm-border)',
    'border: 0',
    'border: none',
    'border-left: 3px solid transparent',
    'border-bottom: 1px solid color-mix(in srgb, currentColor 60%, transparent)',
    'border-color: var(--mm-border) var(--mm-green)',
    'border-top-color: var(--mm-red)',
    'outline: var(--focus-border-width) solid var(--focus-border)',
    'outline: none',
    'outline-color: var(--mm-black)',
    'fill: var(--mm-black)',
    'fill: none',
    'stroke: currentColor',
    'text-decoration: underline',
    'text-decoration: line-through var(--mm-red)',
    'text-decoration-color: var(--mm-red)',
    'caret-color: var(--mm-green)',
    'color: inherit',
    'background: inherit',
    'color: var(--mm-black) !important',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toEqual([]);
  });

  it.each([
    'color: white',
    'color: black',
    'color: red',
    'color: rgb(1, 2, 3)',
    'color: rgba(39, 35, 35, 0.66)',
    'color: hsl(10 20% 30%)',
    'background-color: white',
    'background: white',
    'background: rgba(0, 0, 0, 0.5)',
    'background: linear-gradient(to bottom, white, transparent)',
    'background-image: linear-gradient(to bottom, var(--mm-green), #fff)',
    'background: linear-gradient(135deg, var(--mm-green), var(--mm-blue))',
    'background-color: color-mix(in srgb, white 20%, transparent)',
    'background: var(--mm-beige) url(a.png)',
    'border: 1px solid white',
    'border: 1px solid rgba(54, 130, 111, 0.16)',
    'border-color: rgba(54, 130, 111, 0.16)',
    'border-left-color: black',
    'border-bottom: 2px solid #272323',
    'outline: 2px solid red',
    'outline-color: orange',
    'fill: white',
    'stroke: rgb(0 0 0)',
    'text-decoration: underline red',
    'text-decoration-color: black',
    'caret-color: blue',
    'accent-color: green',
    // A part of a value may be a token while another is not.
    'border: 1px solid var(--mm-border) white',
    'background: var(--mm-beige), white',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toHaveLength(1);
  });

  it('names the tokens when it refuses a colour', async () => {
    const [finding] = await ruleFindings('color: white', ALLOWED_LIST);

    expect(finding.text).toContain('--mm-*');
  });

  // A property the lists do not name can still hold one, in a custom property or a filter.
  it.each([
    '--tint: rgba(1, 2, 3, 0.5)',
    '--tint: hsl(10 20% 30%)',
    '--tint: #abcdef',
    '--tint: white',
    'filter: drop-shadow(0 0 2px rgb(0 0 0))',
    'filter: drop-shadow(0 0 2px black)',
    'mask: linear-gradient(rgba(0, 0, 0, 0.1), var(--mm-green))',
  ])('refuses a colour function, a hex or a named colour in %s', async (declaration) => {
    const refused = (await findings(VIEW, declaration)).filter((w) => w.severity === 'error');

    expect(refused).toHaveLength(1);
  });

  it.each(['--tint: var(--mm-green)', 'filter: grayscale(1)', 'filter: blur(80px)'])(
    'lets %s go by',
    async (declaration) => {
      expect(await findings(VIEW, declaration)).toEqual([]);
    },
  );
});

describe('a corner is a radius token', () => {
  it.each([
    'border-radius: var(--radius-card)',
    'border-radius: var(--radius-control) var(--radius-control) 0 0',
    'border-radius: 0 0 var(--radius-card) var(--radius-card)',
    'border-radius: 0',
    'border-radius: 50%',
    'border-radius: calc(var(--radius-control) / 3)',
    'border-radius: inherit',
    'border-top-left-radius: inherit',
    'border-bottom-right-radius: var(--radius-pill)',
    'border-start-start-radius: var(--radius-sheet)',
    'border-end-end-radius: 0',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toEqual([]);
  });

  it.each([
    'border-radius: 8px',
    'border-radius: 0.5rem',
    'border-radius: 50px',
    'border-radius: 999px',
    'border-radius: 25%',
    'border-radius: var(--radius-card) 4px',
    'border-radius: calc(var(--radius-control) / 3 + 1px)',
    'border-radius: calc(10px / 3)',
    'border-top-left-radius: 10px',
    'border-top-right-radius: 4px',
    'border-bottom-left-radius: 1em',
    'border-start-end-radius: 6px',
    'border-radius: var(--space-2)',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toHaveLength(1);
  });

  it('names the tokens when it refuses a radius', async () => {
    const [finding] = await ruleFindings('border-top-left-radius: 10px', ALLOWED_LIST);

    expect(finding.text).toContain('--radius-*');
  });
});

describe('a shadow is a shadow token', () => {
  it.each([
    'box-shadow: var(--shadow-card)',
    'box-shadow: var(--shadow-float)',
    'box-shadow: var(--focus-halo)',
    'box-shadow: var(--focus-halo-inset)',
    'box-shadow: var(--focus-halo-on-dark)',
    'box-shadow: var(--focus-halo), var(--shadow-card)',
    'box-shadow: none',
    'box-shadow: inherit',
    'text-shadow: none',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toEqual([]);
  });

  it.each([
    'box-shadow: 0 1px 2px black',
    'box-shadow: 0 1px 2px var(--mm-black)',
    'box-shadow: 0 0 0 1px var(--mm-border)',
    'box-shadow: var(--shadow-card), 0 0 0 1px var(--mm-border)',
    'box-shadow: inset 0 0 0 2px var(--mm-green)',
    'box-shadow: var(--mm-black)',
    'text-shadow: 0 1px var(--mm-black)',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toHaveLength(1);
  });

  it('names the tokens when it refuses a shadow', async () => {
    const [finding] = await ruleFindings('box-shadow: 0 1px 2px black', ALLOWED_LIST);

    expect(finding.text).toContain('--shadow-*');
  });
});

describe('a type size is a text token', () => {
  it.each([
    'font-size: var(--text-xs)',
    'font-size: var(--text-sm)',
    'font-size: var(--text-md)',
    'font-size: var(--text-lg)',
    'font-size: var(--text-xl)',
    'font-size: var(--text-2xl)',
    'font-size: inherit',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toEqual([]);
  });

  it.each([
    'font-size: 13px',
    'font-size: 0.8rem',
    'font-size: 1.2em',
    'font-size: 120%',
    'font-size: larger',
    'font-size: small',
    'font-size: calc(var(--text-sm) * 1.1)',
    'font-size: var(--text-3xl)',
    'font-size: var(--space-4)',
    'font-size: 0',
    // A point size is print's unit: the print rules disable the gate on the line, as they do for a margin.
    'font-size: 28pt',
    'font-size: 10.5pt',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toHaveLength(1);
  });

  it('names the tokens when it refuses a size', async () => {
    const [finding] = await ruleFindings('font-size: 13px', ALLOWED_LIST);

    expect(finding.text).toContain('--text-*');
  });
});

describe('a custom property read is a custom property defined', () => {
  it.each([
    // base.css defines these, and the gate reads them from there.
    'color: var(--mm-black)',
    'padding: var(--space-2)',
    'border-radius: var(--radius-card)',
    'font-size: var(--text-sm)',
    'box-shadow: var(--shadow-card)',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, UNKNOWN_PROPERTY)).toEqual([]);
  });

  it.each([
    // The misspelling that rendered the market-archive button's white text on a white dialog.
    'color: var(--mm-text-red)',
    'background: var(--mm-reed)',
    'border-radius: var(--radius-large)',
    'font-size: var(--text-huge)',
    'box-shadow: var(--shadow-deep)',
    'padding: var(--space-5)',
    'border: 1px solid var(--mm-border-strong)',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, UNKNOWN_PROPERTY)).toHaveLength(1);
  });

  it('lets a property the same file defines go by', async () => {
    const { results } = await stylelint.lint({
      code: `<template><p /></template>\n<style scoped>\n.x {\n  --row-tint: var(--mm-green);\n  color: var(--row-tint);\n}\n</style>\n`,
      codeFilename: resolvePath(process.cwd(), COMPONENT),
      configFile: resolvePath(process.cwd(), 'stylelint.config.js'),
    });

    expect(results[0].warnings).toEqual([]);
  });

  it('is an error, as every rule is', async () => {
    const [finding] = await ruleFindings('color: var(--mm-text-red)', UNKNOWN_PROPERTY);

    expect(finding.severity).toBe('error');
  });
});

describe('a refusal is an error in every file', () => {
  it.each([
    'color: white',
    'color: #abcdef',
    'background: rgba(0, 0, 0, 0.5)',
    'border-radius: 8px',
    'border-top-left-radius: 10px',
    'box-shadow: 0 1px 2px black',
    'font-size: 13px',
    'color: var(--mm-text-red)',
  ])('refuses %s', async (declaration) => {
    for (const file of [VIEW, COMPONENT]) {
      const severities = (await findings(file, declaration)).map((w) => w.severity);

      expect(severities.length).toBeGreaterThan(0);
      expect(new Set(severities)).toEqual(new Set(['error']));
    }
  });
});
