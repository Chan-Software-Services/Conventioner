import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { BASE_CSS, BASE_TOKENS, parseTokens } from './helpers/baseTokens';
import { SEAT_TONES, sectionPaint, seatPaint } from '@/components/layout/layoutDrawing';

const AA_NORMAL = 4.5;

const DESIGN_SYSTEM = readFileSync(resolvePath(process.cwd(), '../docs/design-system.md'), 'utf8');

const VENDORS_VIEW = readFileSync(resolvePath(process.cwd(), 'src/views/VendorsView.vue'), 'utf8');

const tokenHex = (name: string): string =>
  `#${resolve(name)
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;

type Rgb = [number, number, number];

function toRgb(value: string): Rgb | null {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = value.match(
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+))?\s*\)$/i,
  );
  if (!rgba) return null;
  const [r, g, b] = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
  if (rgba[4] === undefined) return [r, g, b];
  return [r, g, b];
}

function alphaOf(value: string): number {
  const m = value.match(/^rgba\([^)]*[,/]\s*([\d.]+)\s*\)$/i);
  return m ? Number(m[1]) : 1;
}

function over(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return [0, 1, 2].map((i) => Math.round(alpha * fg[i] + (1 - alpha) * bg[i])) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function colourGroups(names: string[], from: Record<string, string>): string[][] {
  const named = new Map<string, string[]>();
  for (const name of names) {
    const key = `${toRgb(from[name]!)!.join(',')},${alphaOf(from[name]!)}`;
    named.set(key, [...(named.get(key) ?? []), name]);
  }
  return [...named.values()];
}

const { tokens, aliases } = BASE_TOKENS;
const literals = Object.keys(tokens).filter((name) => !(name in aliases));

function resolve(name: string): Rgb {
  const raw = tokens[name];
  if (raw === undefined) throw new Error(`${name} is not declared in base.css`);
  const rgb = toRgb(raw);
  if (!rgb) throw new Error(`${name} is "${raw}", which this test cannot read`);
  return rgb;
}

function inkOn(name: string, ground: Rgb): Rgb {
  return over(resolve(name), alphaOf(tokens[name]), ground);
}

const WHITE: Rgb = [255, 255, 255];

const LAYOUT_PAIRS: Array<[string, string]> = [
  ...Array.from({ length: 8 }, (_, i): [string, string] => [
    `--layout-section-${i + 1}-fill`,
    `--layout-section-${i + 1}-edge`,
  ]),
  ['--layout-no-section-fill', '--layout-no-section-edge'],
  ['--layout-zone-fill', '--layout-zone-edge'],
];

const LAYOUT_OUTS: Array<[string, string]> = Array.from({ length: 8 }, (_, i) => [
  `--layout-section-${i + 1}-out`,
  `--layout-section-${i + 1}-fill`,
]);

const BUTTON_STATES: Array<[string, string[], string[]]> = [
  ['--mm-green', ['--mm-green-hover', '--mm-green-pressed'], ['white']],
  ['--mm-grey', ['--mm-grey-hover', '--mm-grey-pressed'], ['white']],
  ['white', ['--mm-white-hover', '--mm-white-pressed'], ['--mm-black', '--mm-red']],
  ['--on-fill', ['--on-fill-hover', '--on-fill-pressed'], ['--mm-black']],
  ['--mm-yellow', ['--mm-yellow-hover'], ['--mm-black']],
  ['--mm-beige', ['--mm-beige-hover'], ['--mm-black']],
];

const ROLES: Record<string, string> = {
  '--mark': '--mm-grey',
  '--on-fill': '--mm-beige',
  '--brand-fill': '--mm-green',
  '--brand-fill-hover': '--mm-green-hover',
  '--brand-fill-pressed': '--mm-green-pressed',
  '--brand-ink': '--mm-white',
  '--brand-line': '--mm-green',
  '--brand-words': '--mm-green',
  '--brand-sign': '--mm-green',
  '--brand-focus': '--focus-border-on-fill',
  '--bar-fill': '--mm-black',
  '--bar-ink': '--mm-white',
  '--bar-ink-quiet': '--mm-text-muted-on-dark',
  '--bar-ink-hover': '--mm-text-hover-on-dark',
  '--bar-shade': '--edge-shade-on-dark',
  '--bar-sign': '--mm-green',
  '--look-ground': '--mm-white',
  '--look-ground-line': '--mm-border',
  '--look-ground-quiet': '--mm-text-muted',
};

const MIN_STEP = 1.04;

describe('the palette carries a contrast contract', () => {
  const LIGHT_GROUNDS: Array<[string, Rgb]> = [
    ['white', WHITE],
    ['--mm-beige', resolve('--mm-beige')],
  ];

  const INK_ON_LIGHT = [
    '--mm-black',
    '--mm-text-muted',
    '--mm-text-muted-on-beige',
    '--mm-text-yellow',
    '--mm-text-yellow-on-tint',
    '--mm-text-red-on-tint',
    '--mm-text-link',
    '--mm-text-green',
    '--mm-green',
  ];

  for (const token of INK_ON_LIGHT) {
    for (const [groundName, ground] of LIGHT_GROUNDS) {
      if (
        groundName === '--mm-beige' &&
        !['--mm-black', '--mm-text-muted-on-beige', '--mm-text-link'].includes(token)
      )
        continue;
      it(`${token} is legible on ${groundName}`, () => {
        expect(contrast(inkOn(token, ground), ground)).toBeGreaterThanOrEqual(AA_NORMAL);
      });
    }
  }

  it('--mm-text-muted-on-dark is legible on --mm-black', () => {
    const ground = resolve('--mm-black');
    expect(contrast(inkOn('--mm-text-muted-on-dark', ground), ground)).toBeGreaterThanOrEqual(
      AA_NORMAL,
    );
  });

  it('--mm-text-hover-on-dark is legible on --mm-black, between resting and active', () => {
    const ground = resolve('--mm-black');
    const hover = contrast(inkOn('--mm-text-hover-on-dark', ground), ground);
    expect(hover).toBeGreaterThanOrEqual(AA_NORMAL);
    expect(hover).toBeGreaterThan(contrast(inkOn('--mm-text-muted-on-dark', ground), ground));
    expect(hover).toBeLessThan(contrast(WHITE, ground));
  });

  it('--mm-green, the current-tab dot, is visible on --mm-black', () => {
    const ground = resolve('--mm-black');
    expect(contrast(inkOn('--mm-green', ground), ground)).toBeGreaterThanOrEqual(3);
  });

  it('--color-text is legible on --color-background, which is what body sets', () => {
    const ground = resolve('--color-background');
    expect(contrast(inkOn('--color-text', ground), ground)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  const FILL_STEPS = [
    '--mm-fill-third',
    '--mm-fill-two-thirds',
    '--mm-fill-nearly',
    '--mm-fill-full',
  ];

  it('each How full step is visibly darker than the one before, from the white of an empty cell', () => {
    const steps = [WHITE, ...FILL_STEPS.map(resolve)];
    for (let i = 1; i < steps.length; i++) {
      expect(alphaOf(tokens[FILL_STEPS[i - 1]!]!), FILL_STEPS[i - 1]).toBe(1);
      expect(luminance(steps[i]!), FILL_STEPS[i - 1]).toBeLessThan(luminance(steps[i - 1]!));
      expect(contrast(steps[i]!, steps[i - 1]!), FILL_STEPS[i - 1]).toBeGreaterThanOrEqual(1.15);
    }
  });

  const FILLS: Array<[string, 'white' | '--mm-black']> = [
    ['--mm-green', 'white'],
    ['--mm-yellow', '--mm-black'],
    ['--mm-beige', '--mm-black'],
    ['--mm-red', 'white'],
    ['--mm-grey', 'white'],
    ['--mm-blue', 'white'],
    ['--layout-floor', '--mm-black'],
    ...FILL_STEPS.map((step): [string, '--mm-black'] => [step, '--mm-black']),
  ];

  for (const [fill, ink] of FILLS) {
    it(`${ink} is legible on the ${fill} fill`, () => {
      const inkRgb = ink === 'white' ? WHITE : resolve('--mm-black');
      expect(contrast(inkRgb, resolve(fill))).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  const CHIPS: Array<[string, string]> = [
    ['--mm-chip-positive', '--mm-text-green'],
    ['--mm-chip-attention', '--mm-text-yellow-on-tint'],
    ['--mm-chip-informational', '--mm-blue'],
    ['--mm-chip-destructive', '--mm-text-red-on-tint'],
  ];

  for (const [ground, ink] of CHIPS) {
    it(`${ink} is legible on the ${ground} ground`, () => {
      expect(alphaOf(tokens[ground])).toBe(1);
      expect(contrast(inkOn(ink, resolve(ground)), resolve(ground))).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
    });
  }

  const TINTS = ['--mm-tint-attention', '--mm-tint-attention-light'];
  const INKS_ON_TINTS = [
    '--mm-black',
    '--mm-text-muted-on-beige',
    '--mm-text-link',
    '--mm-text-yellow-on-tint',
    '--mm-text-green',
  ];
  const INKS_REFUSED_ON_TINTS: Array<[string, string, string]> = [
    ['--mm-text-muted', '--mm-tint-attention', '--mm-text-muted-on-beige'],
    ['--mm-text-yellow', '--mm-tint-attention', '--mm-text-yellow-on-tint'],
    ['--mm-text-yellow', '--mm-tint-attention-light', '--mm-text-yellow-on-tint'],
    ['--mm-green', '--mm-tint-attention', '--mm-text-green'],
    ['--mm-green', '--mm-tint-attention-light', '--mm-text-green'],
  ];

  for (const tint of TINTS) {
    for (const ink of INKS_ON_TINTS) {
      it(`${ink} is legible on the ${tint} ground`, () => {
        expect(alphaOf(tokens[tint])).toBe(1);
        expect(contrast(inkOn(ink, resolve(tint)), resolve(tint))).toBeGreaterThanOrEqual(
          AA_NORMAL,
        );
      });
    }
  }

  it('--mm-text-muted is legible on the light attention tint', () => {
    const tint = resolve('--mm-tint-attention-light');
    expect(contrast(inkOn('--mm-text-muted', tint), tint)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  for (const [ink, tint, instead] of INKS_REFUSED_ON_TINTS) {
    it(`${ink} is below AA on ${tint}, so ${instead} takes its place there`, () => {
      expect(contrast(inkOn(ink, resolve(tint)), resolve(tint))).toBeLessThan(AA_NORMAL);
      expect(contrast(inkOn(instead, resolve(tint)), resolve(tint))).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
    });
  }

  const NOTE_GROUND = '--mm-tint-note';
  const INKS_ON_NOTE = ['--mm-black', '--mm-text-link', '--mm-text-muted-on-beige'];

  for (const ink of INKS_ON_NOTE) {
    it(`${ink} is legible on the ${NOTE_GROUND} ground`, () => {
      expect(alphaOf(tokens[NOTE_GROUND])).toBe(1);
      expect(
        contrast(inkOn(ink, resolve(NOTE_GROUND)), resolve(NOTE_GROUND)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  it(`--mm-text-muted is below AA on ${NOTE_GROUND}, so --mm-text-muted-on-beige takes its place there`, () => {
    const ground = resolve(NOTE_GROUND);
    expect(contrast(inkOn('--mm-text-muted', ground), ground)).toBeLessThan(AA_NORMAL);
  });

  const labOf = (rgb: Rgb): [number, number, number] => {
    const [r, g, b] = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const xyz = [
      (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
      0.2126729 * r + 0.7151522 * g + 0.072175 * b,
      (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
    ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116));
    return [116 * xyz[1]! - 16, 500 * (xyz[0]! - xyz[1]!), 200 * (xyz[1]! - xyz[2]!)];
  };
  const deltaE = (a: Rgb, b: Rgb): number => {
    const [l1, a1, b1] = labOf(a);
    const [l2, a2, b2] = labOf(b);
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
  };

  const GROUNDS_TOLD_APART: Array<[string, string]> = [
    ['white', '--mm-tint-attention-light'],
    ['--mm-tint-attention-light', '--mm-tint-attention'],
    ['white', '--mm-tint-attention'],
    ['--mm-chip-attention', '--mm-tint-attention'],
    ['--mm-chip-attention', '--mm-tint-attention-light'],
  ];

  for (const [one, other] of GROUNDS_TOLD_APART) {
    it(`${one} and ${other} stand at a CIE76 distance of 5 or more`, () => {
      expect(
        deltaE(one === 'white' ? WHITE : resolve(one), other === 'white' ? WHITE : resolve(other)),
      ).toBeGreaterThanOrEqual(5);
    });
  }

  it('no two colour tokens hold one literal value: a colour that is two names is one literal and an alias', () => {
    expect(colourGroups(literals, tokens).filter((names) => names.length > 1)).toEqual([]);
  });

  const SHARED_COLOURS: Record<string, string[]> = {
    '--mm-gold-tint': ['--mm-chip-attention', '--layout-section-1-fill'],
    '--mm-green-tint': ['--mm-chip-positive', '--layout-section-4-fill'],
  };

  for (const [primitive, users] of Object.entries(SHARED_COLOURS)) {
    it(`${users.join(' and ')} are each ${primitive}, a literal named for the colour`, () => {
      expect(literals).toContain(primitive);
      expect(users.map((user) => aliases[user])).toEqual(users.map(() => primitive));
    });
  }

  it('no section fill aliases a token named for a use: each is a literal or a shared primitive', () => {
    const fills = LAYOUT_PAIRS.map(([fill]) => fill);
    expect(fills.filter((fill) => fill in aliases && !(aliases[fill]! in SHARED_COLOURS))).toEqual(
      [],
    );
  });

  it('every colour a section fill shares with another token is that token an alias of the one primitive', () => {
    const sharedBySection = LAYOUT_PAIRS.flatMap(([fill]) =>
      colourGroups(Object.keys(tokens), tokens).filter(
        (names) => names.includes(fill) && names.length > 1,
      ),
    );
    for (const names of sharedBySection) {
      const primitive = names.find((name) => name in SHARED_COLOURS);
      expect(primitive, names.join(' ')).toBeDefined();
      expect(
        names.filter((name) => name !== primitive).map((name) => aliases[name]),
        names.join(' '),
      ).toEqual(names.filter((name) => name !== primitive).map(() => primitive));
    }
  });

  it('two spellings of one translucent colour are one literal value', () => {
    const spelled = parseTokens(':root { --x: rgba(0, 0, 0, 0.5); --y: rgba(0,0,0,.5); }').tokens;
    expect(colourGroups(Object.keys(spelled), spelled)).toEqual([['--x', '--y']]);
  });

  const NEAR_DUPLICATE = 2;

  const TOLD_APART_BY_OTHER_MEANS: Array<[string, string, string]> = [
    [
      '--mm-fill-nearly',
      '--layout-section-4-out',
      'a cell of the How full table is a square in a grid of white gaps, its step said in words; a checked-out seat is a table drawn on the map, edged in its section green',
    ],
    [
      '--mm-fill-third',
      '--mm-green-tint',
      'a cell of the How full table is a square in a grid of white gaps; a positive chip is a pill round its words, in green ink; a table of section 4 is drawn on the map, edged in green, with its number in black',
    ],
    [
      '--mm-chip-informational',
      '--layout-section-2-fill',
      'an informational chip is a pill round its words, in blue ink; a table of section 2 is drawn on the map, edged in blue, with its number in black',
    ],
    [
      '--mm-beige',
      '--layout-no-section-fill',
      'a card fill is a block of the page, with no edge of its own; a table in no section is drawn on the map, edged in grey, with its number in black',
    ],
    [
      '--mm-white-pressed',
      '--layout-zone-fill',
      'a pressed button is a flat block with its label in black; a no-table zone is hatched with diagonal lines inside a dashed edge',
    ],
    [
      '--layout-floor',
      '--layout-zone-fill',
      'the floor is the plain ground of the whole map; a no-table zone on it is hatched with diagonal lines inside a dashed edge',
    ],
    [
      '--on-fill-pressed',
      '--layout-zone-hatch',
      'a pressed switch is a flat block with bold words, for as long as it is held; the hatch is thin lines across a no-table zone of the map',
    ],
  ];

  const opaqueLiterals = literals.filter((name) => alphaOf(tokens[name]!) === 1);
  const nearPairs = (): Array<[string, string]> =>
    opaqueLiterals.flatMap((one, i) =>
      opaqueLiterals
        .slice(i + 1)
        .filter((other) => deltaE(resolve(one), resolve(other)) < NEAR_DUPLICATE)
        .map((other): [string, string] => [one, other]),
    );
  const orderedPair = (pair: string[]) => [...pair].sort().join(' ');

  it(`no two colour tokens stand within a CIE76 distance of ${NEAR_DUPLICATE}, bar the pairs named here`, () => {
    expect(nearPairs().map(orderedPair).sort()).toEqual(
      TOLD_APART_BY_OTHER_MEANS.map(([one, other]) => orderedPair([one, other])).sort(),
    );
  });

  for (const [one, other, reason] of TOLD_APART_BY_OTHER_MEANS) {
    it(`${one} and ${other} stay named as near pairs only while they stand under ${NEAR_DUPLICATE} apart`, () => {
      expect(reason.length).toBeGreaterThan(0);
      expect(deltaE(resolve(one), resolve(other))).toBeLessThan(NEAR_DUPLICATE);
    });
  }

  for (const [rest, steps, inks] of BUTTON_STATES) {
    const restRgb = rest === 'white' ? WHITE : resolve(rest);
    for (const state of steps) {
      for (const ink of inks) {
        it(`${ink} is legible on the ${state} fill`, () => {
          expect(alphaOf(tokens[state])).toBe(1);
          const inkRgb = ink === 'white' ? WHITE : inkOn(ink, resolve(state));
          expect(contrast(inkRgb, resolve(state))).toBeGreaterThanOrEqual(AA_NORMAL);
        });
      }
    }
    it(`${steps.join(' then ')} each step visibly further from ${rest}`, () => {
      const fills = [restRgb, ...steps.map(resolve)];
      const way = Math.sign(luminance(fills[1]) - luminance(fills[0]));
      for (let i = 1; i < fills.length; i++) {
        expect(Math.sign(luminance(fills[i]) - luminance(fills[i - 1])), steps[i - 1]).toBe(way);
        expect(contrast(fills[i], fills[i - 1]), steps[i - 1]).toBeGreaterThanOrEqual(MIN_STEP);
      }
    });
  }

  const CHART_MARKS = ['--mm-chart-yellow', '--mm-blue', '--mm-green', '--mm-red'];

  for (const mark of CHART_MARKS) {
    it(`${mark} is visible as a chart mark on white`, () => {
      expect(contrast(inkOn(mark, WHITE), WHITE)).toBeGreaterThanOrEqual(3);
    });
  }

  it('white is never put on --mm-yellow, which is a black-text fill', () => {
    expect(contrast(WHITE, resolve('--mm-yellow'))).toBeLessThan(AA_NORMAL);
  });

  it('names white as the ground the contrast pairs are measured on', () => {
    expect(resolve('--mm-white')).toEqual(WHITE);
  });

  it('names each role as the colour it stands for, so its pairs are the ones measured here', () => {
    expect(Object.fromEntries(Object.keys(ROLES).map((role) => [role, aliases[role]]))).toEqual(
      ROLES,
    );
  });

  it('exempts only tokens that never carry text', () => {
    const known = new Set([
      ...INK_ON_LIGHT,
      '--mm-text-muted-on-dark',
      '--mm-text-hover-on-dark',
      '--color-text',
      '--color-background',
      ...FILLS.map(([f]) => f),
      ...CHIPS.map(([ground]) => ground),
      ...TINTS,
      NOTE_GROUND,
      ...BUTTON_STATES.flatMap(([, steps]) => steps),
      ...Object.keys(SHARED_COLOURS),
      ...CHART_MARKS,
      ...Object.keys(ROLES),
      '--focus-border',
      '--focus-border-on-fill',
      '--mm-border',
      '--mm-border-soft',
      '--mm-scrim',
      '--mm-scrim-soft',
      '--mm-white',
      '--hover-grey',
      '--edge-shade',
      '--edge-shade-on-dark',
      ...LAYOUT_PAIRS.flat(),
      ...LAYOUT_OUTS.map(([out]) => out),
      '--layout-zone-hatch',
    ]);
    const unaccounted = Object.keys(tokens).filter((t) => !known.has(t));
    expect(unaccounted).toEqual([]);
  });
});

describe('the section palette carries its own contract', () => {
  const INK_ON_A_TABLE = 7;
  const A_BOUNDARY = 3;

  it('has eight colours, a fill, an edge and an out shade each', () => {
    const numbers = Object.keys(tokens)
      .map((name) => name.match(/^--layout-section-(\d+)-(fill|edge|out)$/))
      .filter((match): match is RegExpMatchArray => match !== null)
      .map((match) => `${match[1]}-${match[2]}`);
    expect(numbers.sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => [
        `${i + 1}-edge`,
        `${i + 1}-fill`,
        `${i + 1}-out`,
      ]).flat(),
    );
  });

  const SECTION_NAMES = ['gold', 'blue', 'terracotta', 'green', 'violet', 'teal', 'rose', 'olive'];
  const ratio = (a: string, b: Rgb): string => contrast(resolve(a), b).toFixed(2);
  const sectionLines = new Map(
    [...BASE_CSS.matchAll(/^\s*(--layout-[\w-]+):[^;]+;\s*\/\*([^*]*)\*\/$/gm)].map(
      ([, name, said]) => [name!, said!.trim()],
    ),
  );

  for (let i = 1; i <= 8; i++) {
    const fill = `--layout-section-${i}-fill`;
    const edge = `--layout-section-${i}-edge`;
    const out = `--layout-section-${i}-out`;

    it(`base.css states section ${i}'s figures as the tokens measure them`, () => {
      const floor = resolve('--layout-floor');
      expect(sectionLines.get(fill)).toBe(
        `${SECTION_NAMES[i - 1]}; --mm-black on it: ${ratio('--mm-black', resolve(fill))}`,
      );
      expect(sectionLines.get(edge)).toBe(
        `on the floor: ${ratio(edge, floor)}; on white: ${ratio(edge, WHITE)}`,
      );
      expect(sectionLines.get(out)).toBe(
        `--mm-black on it: ${ratio('--mm-black', resolve(out))}; from the tint: ${ratio(out, resolve(fill))}`,
      );
    });

    it(`design-system.md's table gives section ${i}'s colours and figures as the tokens measure them`, () => {
      const row = DESIGN_SYSTEM.split('\n').find((line) => line.startsWith(`| ${i} `));
      const cells = row?.split('|').map((cell) => cell.replace(/`/g, '').trim());
      expect(cells?.slice(2, 8)).toEqual([
        SECTION_NAMES[i - 1],
        tokenHex(fill),
        `${ratio('--mm-black', resolve(fill))}:1`,
        tokenHex(edge),
        `${ratio(edge, resolve('--layout-floor'))}:1`,
        `${ratio(edge, WHITE)}:1`,
      ]);
    });
  }

  for (let i = 1; i <= 8; i++) {
    it(`design-system.md's out shade table gives section ${i}'s shade and figures as the tokens measure them`, () => {
      const out = `--layout-section-${i}-out`;
      const row = DESIGN_SYSTEM.split('\n').filter((line) => line.startsWith(`| ${i} `))[1];
      const cells = row?.split('|').map((cell) => cell.replace(/`/g, '').trim());
      expect(cells?.slice(2, 6)).toEqual([
        SECTION_NAMES[i - 1],
        tokenHex(out),
        `${ratio('--mm-black', resolve(out))}:1`,
        `${ratio(out, resolve(`--layout-section-${i}-fill`))}:1`,
      ]);
    });
  }

  const A_LIGHTNESS_STEP = 1.5;
  for (const [out, tint] of LAYOUT_OUTS) {
    it(`--mm-black reads at 7:1 on ${out}, which stands at 1.5:1 from ${tint}`, () => {
      expect(alphaOf(tokens[out])).toBe(1);
      expect(contrast(resolve('--mm-black'), resolve(out))).toBeGreaterThanOrEqual(INK_ON_A_TABLE);
      expect(contrast(resolve(out), resolve(tint))).toBeGreaterThanOrEqual(A_LIGHTNESS_STEP);
    });
  }

  for (const [fill, edge] of LAYOUT_PAIRS) {
    it(`--mm-black reads at 7:1 on ${fill}`, () => {
      expect(alphaOf(tokens[fill])).toBe(1);
      expect(contrast(resolve('--mm-black'), resolve(fill))).toBeGreaterThanOrEqual(INK_ON_A_TABLE);
    });

    it(`${edge} stands at 3:1 against the floor and against white`, () => {
      expect(alphaOf(tokens[edge])).toBe(1);
      expect(contrast(resolve(edge), resolve('--layout-floor'))).toBeGreaterThanOrEqual(A_BOUNDARY);
      expect(contrast(resolve(edge), WHITE)).toBeGreaterThanOrEqual(A_BOUNDARY);
    });
  }

  const colourOf = (value: string): Rgb => (value === 'white' ? WHITE : resolve(value));

  for (let i = 1; i <= 8; i++) {
    for (const tone of SEAT_TONES) {
      it(`a ${tone} seat of section colour ${i} numbers at 7:1 and edges at 3:1`, () => {
        const paint = seatPaint(tone, sectionPaint(i));
        const fill = colourOf(paint.fill);
        expect(contrast(colourOf(paint.ink), fill)).toBeGreaterThanOrEqual(INK_ON_A_TABLE);
        expect(contrast(colourOf(paint.edge), resolve('--layout-floor'))).toBeGreaterThanOrEqual(
          A_BOUNDARY,
        );
        if (tone === 'outlined') {
          expect(contrast(colourOf(paint.edge), fill)).toBeGreaterThanOrEqual(A_BOUNDARY);
        }
      });
    }
  }

  it("a zone's label reads at 7:1 on both greys of its hatch", () => {
    for (const ground of ['--layout-zone-fill', '--layout-zone-hatch']) {
      expect(contrast(resolve('--mm-black'), resolve(ground)), ground).toBeGreaterThanOrEqual(
        INK_ON_A_TABLE,
      );
    }
  });
});

describe('the focus halo measures what the design system states', () => {
  function haloColour(name: string): { rgb: Rgb; alpha: number } {
    const value = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, '').match(
      new RegExp(`${name}\\s*:\\s*([^;]+);`),
    )?.[1];
    const rgba = value?.match(/rgba\([^)]*\)/g)?.at(-1);
    if (!rgba) throw new Error(`${name} carries no rgba() colour in base.css`);
    return { rgb: toRgb(rgba)!, alpha: alphaOf(rgba) };
  }

  const glow = haloColour('--focus-halo');
  const darkGlow = haloColour('--focus-halo-on-dark');

  it('the glow is the mark, 1.57:1 on white and 1.49:1 on beige', () => {
    expect(glow.rgb).toEqual(resolve('--mark'));
    expect(contrast(over(glow.rgb, glow.alpha, WHITE), WHITE)).toBe(1.57);
    const beige = resolve('--mm-beige');
    expect(contrast(over(glow.rgb, glow.alpha, beige), beige)).toBe(1.49);
  });

  it('the white halo is 3.17:1 on --mm-black, past the 3:1 a focus indicator wants', () => {
    const black = resolve('--mm-black');
    const ratio = contrast(over(darkGlow.rgb, darkGlow.alpha, black), black);
    expect(ratio).toBe(3.17);
    expect(ratio).toBeGreaterThanOrEqual(3);
  });

  it('the inset halo on a phone is the same colour as the dark halo', () => {
    expect(haloColour('--focus-halo-on-dark-inset')).toEqual(darkGlow);
  });

  it('the inset grey halo is the same colour as the grey halo', () => {
    expect(haloColour('--focus-halo-inset')).toEqual(glow);
  });

  it('the grey border is past 3:1 on white, beige, --mm-black and a toggle that is on', () => {
    const ring = resolve('--focus-border');
    expect(ring).toEqual(resolve('--mark'));
    expect(contrast(ring, WHITE)).toBe(4.63);
    expect(contrast(ring, resolve('--mm-beige'))).toBe(3.72);
    expect(contrast(ring, resolve('--mm-black'))).toBe(3.36);
    expect(contrast(resolve('--mark'), resolve('--on-fill'))).toBe(3.72);
  });

  it('the deep line is past 3:1 on the green and grey fills it marks, on their hovers and on a toggle that is on', () => {
    const deep = resolve('--focus-border-on-fill');
    expect(contrast(deep, resolve('--brand-fill'))).toBe(3.62);
    expect(contrast(deep, resolve('--brand-fill-hover'))).toBe(3.17);
    expect(contrast(deep, resolve('--mm-grey'))).toBe(3.58);
    expect(contrast(deep, resolve('--mm-grey-hover'))).toBe(3.13);
    expect(contrast(deep, resolve('--on-fill'))).toBe(13.32);
  });
});

describe("the open payment's row is legible on its tint", () => {
  const tint = resolve('--mm-chip-positive');

  for (const ink of ['--mm-black', '--mm-text-muted-on-beige']) {
    it(`${ink} is legible on the open payment's row`, () => {
      expect(contrast(inkOn(ink, tint), tint)).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  it('--mm-text-muted is not, so the row swaps it', () => {
    expect(contrast(inkOn('--mm-text-muted', tint), tint)).toBe(4.27);
  });
});

describe("the open vendor's row is legible on every ground it takes", () => {
  const grounds = [
    ...VENDORS_VIEW.matchAll(
      /\.vendor-row--open \.vendor-row-button[^{]*\{[^}]*background:\s*var\((--[\w-]+)\)/g,
    ),
  ].map((rule) => rule[1]);

  it('its grounds are the on ones', () => {
    expect(grounds).toContain('--on-fill');
    expect(grounds.every((ground) => ground.startsWith('--on-fill'))).toBe(true);
  });

  for (const ground of grounds) {
    it(`its muted lines are legible on ${ground}`, () => {
      const fill = resolve(ground);
      expect(contrast(inkOn('--mm-text-muted-on-beige', fill), fill)).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
    });
  }
});
