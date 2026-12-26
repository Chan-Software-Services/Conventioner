// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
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

beforeAll(() => findings(VIEW, 'color: inherit'), 60_000);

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
    'background: linear-gradient(to bottom, var(--edge-shade), transparent)',
    'background-image: linear-gradient(to left, var(--mm-green), var(--mm-blue))',
    'background-color: color-mix(in srgb, var(--mm-text-muted-on-dark) 20%, transparent)',
    'border: 1px solid var(--mm-border)',
    'border: 1.5px solid',
    'border: 2px dashed var(--mm-border)',
    'border: 0',
    'border: none',
    'border-left: 1px solid transparent',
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
    expect(await refusals(declaration)).toEqual([]);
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
    'border: 1px solid var(--mm-border) white',
    'background: var(--mm-beige), white',
  ])('refuses %s', async (declaration) => {
    expect(await ruleFindings(declaration, ALLOWED_LIST)).toHaveLength(1);
  });

  it('names the tokens when it refuses a colour', async () => {
    const [finding] = await ruleFindings('color: white', ALLOWED_LIST);

    expect(finding.text).toContain('--mm-*');
  });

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

  it.each(['--tint: var(--mm-green)', 'filter: grayscale(1)'])(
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
    'color: var(--mm-black)',
    'padding: var(--space-2)',
    'border-radius: var(--radius-card)',
    'font-size: var(--text-sm)',
    'box-shadow: var(--shadow-card)',
  ])('allows %s', async (declaration) => {
    expect(await ruleFindings(declaration, UNKNOWN_PROPERTY)).toEqual([]);
  });

  it.each([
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

async function refusals(declaration: string, selector = '.x') {
  return (await findings(VIEW, declaration, selector)).filter((w) => w.severity === 'error');
}

describe('a font is named through a token', () => {
  it.each([
    'font-family: var(--font-display)',
    'font-family: var(--font-ui)',
    'font-family: var(--font-code)',
    'font-family: inherit',
    'font: inherit',
  ])('allows %s', async (declaration) => {
    expect(await findings(VIEW, declaration)).toEqual([]);
  });

  it.each([
    "font-family: 'Merge One', sans-serif",
    'font-family: Georgia',
    'font-family: system-ui',
    'font: 600 var(--text-md) Outfit',
  ])('refuses %s', async (declaration) => {
    const [finding] = await refusals(declaration);

    expect(finding.text).toContain('var(--font-ui)');
  });

  it('lets an @font-face name its own face with a reasoned disable', async () => {
    const { results } = await stylelint.lint({
      code: `<template><p /></template>\n<style>\n@font-face {\n  /* stylelint-disable-next-line ${ALLOWED_LIST} -- a face's own name, which the font tokens name */\n  font-family: 'Merge One';\n  src: url('/fonts/a.woff2');\n}\n</style>\n`,
      codeFilename: resolvePath(process.cwd(), VIEW),
      configFile: resolvePath(process.cwd(), 'stylelint.config.js'),
    });

    expect(results[0].warnings).toEqual([]);
  });
});

describe('nothing is blurred', () => {
  it.each([
    'backdrop-filter: saturate(2)',
    '-webkit-backdrop-filter: saturate(2)',
    'filter: blur(80px)',
    '-webkit-filter: blur(2px)',
  ])('refuses %s', async (declaration) => {
    const [finding] = await refusals(declaration);

    expect(finding.text).toMatch(/No (blur|backdrop-filter)/);
  });

  it('does not read a blur refusal as a colour one', async () => {
    const [finding] = await refusals('filter: blur(80px)');

    expect(finding.text).not.toContain('colour');
    expect(finding.text).not.toContain('rgb()');
  });

  it('still reads a colour function in a filter as a colour', async () => {
    const [finding] = await refusals('filter: drop-shadow(0 0 2px rgb(0 0 0))');

    expect(finding.text).toContain('rgb()');
  });
});

describe('a gradient is linear and plain', () => {
  it.each([
    'background-image: radial-gradient(circle, var(--mm-green), transparent)',
    'mask-image: repeating-linear-gradient(to right, var(--mm-green), transparent)',
    'background: conic-gradient(var(--mm-green), var(--mm-blue))',
    'background: repeating-radial-gradient(circle, var(--mm-green), transparent)',
    'background: repeating-conic-gradient(var(--mm-green), var(--mm-blue))',
  ])('refuses %s', async (declaration) => {
    const found = await refusals(declaration);

    expect(found.map((w) => w.text).join(' ')).toContain('no radial, conic or repeating gradient');
  });

  it('names what to write instead', async () => {
    const findingsOfRadial = await refusals(
      'background-image: radial-gradient(circle, var(--mm-green), transparent)',
    );

    expect(findingsOfRadial.map((w) => w.text).join(' ')).toContain('linear-gradient(to <side>');
  });

  it('allows a linear gradient to a side', async () => {
    expect(
      await findings(VIEW, 'background: linear-gradient(to bottom, var(--mm-green), transparent)'),
    ).toEqual([]);
  });
});

describe('a label is written in its own case', () => {
  it.each([
    'text-transform: uppercase',
    'font-variant-caps: all-small-caps',
    'font-variant: small-caps',
    'font-variant-caps: petite-caps',
    'font-variant-caps: titling-caps',
  ])('refuses %s', async (declaration) => {
    const [finding] = await refusals(declaration);

    expect(finding.text).toContain('own case');
  });

  it.each([
    'text-transform: lowercase',
    'text-transform: none',
    'font-variant-numeric: tabular-nums',
    'letter-spacing: 0.12em',
  ])('allows %s', async (declaration) => {
    expect(await findings(VIEW, declaration)).toEqual([]);
  });
});

describe('a side stripe is never drawn', () => {
  it.each([
    'border-inline: 4px solid var(--mm-border)',
    'border-inline-width: 3px',
    'border-width: 0 0 0 4px',
    'border-left: 0.25rem solid var(--mm-border)',
    'border-inline-start-width: 2px',
    'border-style: none none none solid',
    'border-right: medium solid var(--mm-border)',
    'border-left-width: 0.2em',
    'border-left: solid var(--mm-border)',
    'border-left-style: solid',
    'border-inline-start: var(--focus-border-width) solid var(--mm-border)',
    'border-left: 3px solid var(--mm-green)',
    'border-right: thick solid var(--mm-green)',
    'background: linear-gradient(to right, var(--mm-border) 4px, transparent 4px)',
    'background-image: linear-gradient(90deg, var(--mm-border), transparent)',
    'background: linear-gradient(to right, var(--mm-border), var(--mm-border) 3%, transparent 3%)',
    'mask-image: linear-gradient(to right, var(--mm-black) 4px, transparent 4px)',
    'box-shadow: inset 4px 0 0 var(--mm-border)',
  ])('refuses %s', async (declaration) => {
    expect((await refusals(declaration)).length).toBeGreaterThan(0);
  });

  it.each([
    'border-image: linear-gradient(to bottom, var(--mm-border), transparent) 1',
    'border-image-source: url(x.png)',
    'border-image-width: 0 0 0 4px',
  ])('refuses %s as a border image', async (declaration) => {
    const found = await refusals(declaration);

    expect(found.map((w) => w.text).join(' ')).toContain('No border image');
  });

  it('says a divider is 1px and attention is a tint', async () => {
    const [finding] = await refusals('border-left: 4px solid var(--mm-border)');

    expect(finding.text).toContain('--mm-tint-attention');
    expect(finding.text).toContain('1px');
  });

  it.each([
    'border-inline: 1px solid var(--mm-border)',
    'border-width: 3px',
    'border-width: 0 0 1px',
    'border-left: 0',
    'border-inline-start-width: 0',
    'border-style: dashed',
    'border-right: none',
    'border-left: 1px solid var(--mm-border)',
    'border-bottom: 2px solid var(--mm-green)',
    'border-left-style: none',
    'border-inline-start: 1px dashed var(--mm-border-soft)',
    'background: linear-gradient(to right, var(--mm-border), transparent)',
    'mask-image: linear-gradient(to bottom, var(--mm-black), transparent)',
  ])('allows %s', async (declaration) => {
    expect(await findings(VIEW, declaration)).toEqual([]);
  });
});

describe('nothing moves on hover', () => {
  it.each([
    'transform: translateY(-2px)',
    'translate: 0 -2px',
    'margin-top: var(--space-2)',
    'scale: 1.05',
    'rotate: 3deg',
    'top: -2px',
    'bottom: 2px',
    'left: -2px',
    'right: 2px',
    'inset: -2px',
    'inset-block-start: -2px',
  ])('refuses %s on :hover', async (declaration) => {
    const found = await refusals(declaration, '.x:hover');

    expect(found.map((w) => w.text).join(' ')).toContain('Nothing moves on hover');
  });

  it.each(['border-color: var(--mm-green)', 'box-shadow: var(--shadow-card)'])(
    'allows %s on :hover',
    async (declaration) => {
      expect(await findings(VIEW, declaration, '.x:hover')).toEqual([]);
    },
  );

  it('allows a transform outside :hover', async () => {
    expect(await findings(VIEW, 'transform: translateY(-2px)')).toEqual([]);
  });
});

describe('a transition names what it animates', () => {
  it.each([
    'transition: all 0.2s',
    'transition: color 0.2s, all 0.3s',
    'transition-property: all',
    'transition: 0.4s',
    'transition: 200ms ease-in-out',
    'transition: ease 0.2s 0.1s',
    'transition: 0.2s cubic-bezier(0.1, 0.2, 0.3, 1)',
    'transition: color 0.2s, 0.3s',
  ])('refuses %s', async (declaration) => {
    const [finding] = await refusals(declaration);

    expect(finding.text).toContain('never all');
  });

  it.each([
    'transition: none',
    'transition: inherit',
    'transition: color 0.2s',
    'transition: color 0.2s cubic-bezier(0, 0, 1, 1), opacity 0.2s steps(4, end)',
    'transition: border-color 0.2s, box-shadow 0.2s',
    'transition-property: color',
    'transition: color 0.2s allow-discrete',
    'transition: 0.2s var(--space-1)',
  ])('allows %s', async (declaration) => {
    expect(await findings(VIEW, declaration)).toEqual([]);
  });
});

describe('a heading names its part alone', () => {
  it.each(['detail-eyebrow', 'card__kicker', 'page-overline', 'pretitle'])(
    'refuses a .%s class',
    async (name) => {
      const warnings = await findings(VIEW, 'color: var(--mm-black)', `.${name}`);

      expect(warnings.filter((w) => w.severity === 'error')).toHaveLength(1);
      expect(warnings[0].text).toContain('No eyebrow, kicker, overline or pretitle');
    },
  );

  it('allows a plain class', async () => {
    expect(await findings(VIEW, 'color: var(--mm-black)', '.detail-head')).toEqual([]);
  });
});
