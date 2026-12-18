/**
 * The contrast contract.
 *
 * A token's NAME is its declaration. A token whose name says it carries text must reach WCAG AA
 * against the grounds it appears on; a token that only paints lines or fills is exempt. That is
 * the whole rule, and it lives here rather than in a sidecar map because a second artifact can
 * fall out of step with the CSS, and a name cannot fall out of step with itself.
 *
 * A lint rule was the alternative. It would have to infer which background each usage sits on,
 * which is the hard problem; naming makes that declarative instead.
 *
 * This parses the real `assets/base.css` rather than importing values from TypeScript, so the
 * file that ships is the file under test.
 *
 * Four text colours failed before this existed: `--mm-yellow` as text at 2.15, `--mm-grey` at
 * 1.67, `--mm-green` at 2.65, and a hardcoded `#2196F3` link at 3.12.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { BASE_CSS, BASE_TOKENS, parseTokens } from './helpers/baseTokens';
import { SEAT_TONES, sectionPaint, seatPaint } from '@/components/layout/layoutDrawing';

const AA_NORMAL = 4.5;

const DESIGN_SYSTEM = readFileSync(resolvePath(process.cwd(), '../docs/design-system.md'), 'utf8');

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
  // A translucent token is only meaningful over a ground, so callers composite it themselves.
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

/** A token composited over the ground it is used on, so alpha is accounted for. */
function inkOn(name: string, ground: Rgb): Rgb {
  return over(resolve(name), alphaOf(tokens[name]), ground);
}

const WHITE: Rgb = [255, 255, 255];

/** Each colour a layout draws a table or a zone in (T257): its fill, and the edge round it. */
const LAYOUT_PAIRS: Array<[string, string]> = [
  ...Array.from({ length: 8 }, (_, i): [string, string] => [
    `--layout-section-${i + 1}-fill`,
    `--layout-section-${i + 1}-edge`,
  ]),
  ['--layout-no-section-fill', '--layout-no-section-edge'],
  ['--layout-zone-fill', '--layout-zone-edge'],
];

/** Each section colour's out shade (T501): the fill of a vendor's seat once they checked out, a
 *  darker step of the section's tint, beside the tint it is told from. */
const LAYOUT_OUTS: Array<[string, string]> = Array.from({ length: 8 }, (_, i) => [
  `--layout-section-${i + 1}-out`,
  `--layout-section-${i + 1}-fill`,
]);

/**
 * Each button fill at rest, then the fills it steps to under the pointer and, where it has one,
 * pressed, and the inks set on it. The `.btn` intents have both steps; the fills only a component's
 * own button is drawn in step once, on hover.
 */
const BUTTON_STATES: Array<[string, string[], string[]]> = [
  ['--mm-green', ['--mm-green-hover', '--mm-green-pressed'], ['white']],
  ['--mm-red', ['--mm-red-hover', '--mm-red-pressed'], ['white']],
  // The secondary button, and the row's destructive action on it in red ink.
  ['white', ['--mm-white-hover', '--mm-white-pressed'], ['--mm-black', '--mm-red']],
  [
    '--mm-chip-positive',
    ['--mm-chip-positive-hover', '--mm-chip-positive-pressed'],
    ['--mm-text-green'],
  ],
  ['--mm-yellow', ['--mm-yellow-hover'], ['--mm-black']],
  ['--mm-beige', ['--mm-beige-hover'], ['--mm-black']],
];

/**
 * How far one state's fill must stand from the one before it, as a contrast ratio. The faintest
 * step the product ships is the on toggle's hover, 1.05:1 from its rest, and that still shows; a
 * token nudged nearer its neighbour than this would leave the step unseen.
 */
const MIN_STEP = 1.04;

describe('the palette carries a contrast contract', () => {
  const LIGHT_GROUNDS: Array<[string, Rgb]> = [
    ['white', WHITE],
    ['--mm-beige', resolve('--mm-beige')],
  ];

  // Names that declare "I am text on a light ground".
  const INK_ON_LIGHT = [
    '--mm-black',
    '--mm-text-muted',
    '--mm-text-muted-on-beige',
    '--mm-text-yellow',
    // The attention chip's ink. `--mm-text-yellow` is 4.52 on white and 3.62 on the chip's own
    // ground (3.96 on its paler one), which is how two phase labels shipped below AA - so the chip
    // has its own, and this asserts it on white while the rendered sweep measures the pairing.
    '--mm-text-yellow-on-tint',
    // The destructive chip's ink, for the same reason: `--mm-red` is 4.41 on that chip's ground.
    '--mm-text-red-on-tint',
    '--mm-text-link',
    // Ink on a green TINT, and on white it is darker still - so white is the harder of its two
    // grounds to state here, and the tint pairing is measured by the rendered sweep.
    '--mm-text-green',
    // --mm-green is here AND in FILLS below: it reaches 4.5 both as ink on white and as a fill
    // under white text, so it is one colour doing both jobs. Asserting both directions is what
    // keeps that true.
    '--mm-green',
  ];

  for (const token of INK_ON_LIGHT) {
    for (const [groundName, ground] of LIGHT_GROUNDS) {
      // Beige is a card fill, not a page ground. Three tokens are set on it - `--mm-black`, the
      // disabled ink, which exists BECAUSE `--mm-text-muted` is 4.63 on white and 4.23 on beige,
      // and the link in an answer on the review card. Hold the rest to white only, and say so
      // rather than silently skipping.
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
    // A hover that read dimmer than the resting label, or brighter than the active one, would say
    // the wrong thing about which tab is which.
    expect(hover).toBeGreaterThan(contrast(inkOn('--mm-text-muted-on-dark', ground), ground));
    expect(hover).toBeLessThan(contrast(WHITE, ground));
  });

  /**
   * The dot that marks the market's current tab is green on the dark bar (E28/F04/S02). It carries
   * no text, so it is held to the non-text bar, 3:1 - and a bar retinted darker or a green made
   * lighter for a light ground would take it under without anyone looking at the bar.
   */
  it('--mm-green, the current-tab dot, is visible on --mm-black', () => {
    const ground = resolve('--mm-black');
    expect(contrast(inkOn('--mm-green', ground), ground)).toBeGreaterThanOrEqual(3);
  });

  it('--color-text is legible on --color-background, which is what body sets', () => {
    const ground = resolve('--color-background');
    expect(contrast(inkOn('--color-text', ground), ground)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  /** The How full table's shades, emptiest first, after the card's white of an empty cell. */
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

  // Fills carry text too, and the reciprocal check is what forces a darker green rather than a
  // per-button judgement call. Each fill declares which ink it is legible under.
  const FILLS: Array<[string, 'white' | '--mm-black']> = [
    ['--mm-green', 'white'],
    ['--mm-yellow', '--mm-black'],
    ['--mm-beige', '--mm-black'],
    // Added by E16/F01, and declared as fills here on purpose. Three of the nine reds they retired
    // could not carry white text at all - #f44336, the Reject button, was 3.68 - and that went
    // unnoticed because a hardcoded colour has no name to hold to a contract.
    ['--mm-red', 'white'],
    ['--mm-blue', 'white'],
    // A layout's floor (T257), under the floorplan, the tables and their labels.
    ['--layout-floor', '--mm-black'],
    // How full a cell of the Stats tab's How full table is (T201), its figures in black.
    ...FILL_STEPS.map((step): [string, '--mm-black'] => [step, '--mm-black']),
  ];

  for (const [fill, ink] of FILLS) {
    it(`${ink} is legible on the ${fill} fill`, () => {
      const inkRgb = ink === 'white' ? WHITE : resolve('--mm-black');
      expect(contrast(inkRgb, resolve(fill))).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  /*
   * A chip is its ink on its own ground, and the ground is opaque - its tint already laid over white
   * (bug 43). A translucent tint took on whatever it sat on, so a chip measured on white fell below
   * AA on the beige review card; and the destructive chip's red was 4.41 on its own tint even over
   * white, which nothing measured because no walked screen showed one.
   */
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

  /*
   * A button under the pointer and pressed (T229): a fill a step darker than its rest, then another,
   * each opaque and each held to every ink the button sets on it. `opacity` 0.9 and 0.8 faded the
   * ink with the fill, white on green to 3.81 and 3.21, and nothing measured it, since a state that
   * is not a token has no name to hold to a contract.
   */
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
      // Each state shows: a hover the same as rest, or a press no further than the hover, would
      // leave a tap unseen on a touch screen, where the browser's highlight is off. Every fill
      // darkens but the black, which can only lighten; either way all its steps go one way.
      const fills = [restRgb, ...steps.map(resolve)];
      const way = Math.sign(luminance(fills[1]) - luminance(fills[0]));
      for (let i = 1; i < fills.length; i++) {
        expect(Math.sign(luminance(fills[i]) - luminance(fills[i - 1])), steps[i - 1]).toBe(way);
        expect(contrast(fills[i], fills[i - 1]), steps[i - 1]).toBeGreaterThanOrEqual(MIN_STEP);
      }
    });
  }

  /*
   * A chart's marks (T201): a bar's fill or a part of a split bar carries no text, so it is held to
   * the 3:1 a graphic needs on the white card it is drawn on, laid over that white where it is
   * translucent. Each is listed here, those it shares with the buttons and the text included, so a
   * token retinted for one of those cannot fade a chart unseen.
   */
  const CHART_MARKS = ['--mm-chart-yellow', '--mm-blue', '--mm-green', '--mm-red'];

  for (const mark of CHART_MARKS) {
    it(`${mark} is visible as a chart mark on white`, () => {
      expect(contrast(inkOn(mark, WHITE), WHITE)).toBeGreaterThanOrEqual(3);
    });
  }

  it('white is never put on --mm-yellow, which is a black-text fill', () => {
    // Stated as a test so the reason survives: white on this yellow is 2.15, and someone will
    // eventually reach for it because every other fill in the product takes white.
    expect(contrast(WHITE, resolve('--mm-yellow'))).toBeLessThan(AA_NORMAL);
  });

  it('names white as the ground the contrast pairs are measured on', () => {
    expect(resolve('--mm-white')).toEqual(WHITE);
  });

  it('exempts only tokens that never carry text', () => {
    // If a token is added to base.css, it is either ink (and covered above) or paint (and listed
    // here). A name that is neither should fail this, which is the point.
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
      // Lines, hover states and a scroller's edge shades. These never sit under text.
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
      // The section palette's fills and edges, held by their own contract below.
      ...LAYOUT_PAIRS.flat(),
      ...LAYOUT_OUTS.map(([out]) => out),
      '--layout-zone-hatch',
    ]);
    const unaccounted = Object.keys(tokens).filter((t) => !known.has(t));
    expect(unaccounted).toEqual([]);
  });
});

/**
 * The section palette (T257): a layout draws each section's tables filled with its tint and edged
 * in its hue, a table in no section in grey and a no-table zone hatched. A table's number and a
 * zone's label are `--mm-black` on the fill, held to 7:1, since a number on a table drawn small is
 * small type; an edge is what tells one section's tables from the floor and its name pill from a
 * white page, held to the 3:1 a boundary wants on both.
 */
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

  /**
   * A checked-out vendor's seat (T501) is filled in its section's out shade: its number reads at
   * 7:1 on it, and the shade stands at 1.5:1 from the tint of a vendor still checked in, a step
   * in lightness as plain as the one from the tint to the white of a vendor not checked in yet, so
   * the two are told apart by more than their hue.
   */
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

  /**
   * A day's seats (T422, D40): a table filled in its section's tint, outlined white in its hue, or
   * free on the floor in a dashed grey. Each tone's number reads at 7:1 on its fill, and each
   * edge stands at 3:1 on its own fill's ground and on the floor round it. A section's hue as the
   * number on white (3.83 for gold) or the muted ink on the floor (4.40) would not, so every tone
   * numbers in `--mm-black`.
   */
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

/**
 * The focus halo's figures, as `base.css` and `docs/design-system.md` state them (E38/F01/S01).
 *
 * The halo is a `box-shadow`, not a colour token, so the palette contract above never reads it:
 * this takes the translucent colour out of each halo, lays it over the grounds it is drawn on, and
 * holds the stated ratios, so a change to an alpha breaks here rather than leaving the docs wrong.
 * The light grounds fall below 3:1 by Daniel's choice of look; the dark ground reaches it.
 */
describe('the focus halo measures what its comment says', () => {
  /** The translucent colour in a halo token, and its alpha. */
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

  it('the green glow is 1.58:1 on white and 1.50:1 on beige', () => {
    expect(contrast(over(glow.rgb, glow.alpha, WHITE), WHITE)).toBe(1.58);
    const beige = resolve('--mm-beige');
    expect(contrast(over(glow.rgb, glow.alpha, beige), beige)).toBe(1.5);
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

  it('the inset green halo is the same colour as the green halo', () => {
    expect(haloColour('--focus-halo-inset')).toEqual(glow);
  });

  it('the green border is past 3:1 on white, beige and --mm-black', () => {
    const green = resolve('--mm-green');
    expect(contrast(green, WHITE)).toBe(4.59);
    expect(contrast(green, resolve('--mm-beige'))).toBe(3.68);
    expect(contrast(green, resolve('--mm-black'))).toBe(3.39);
  });

  it('the deep green is past 3:1 on the green and red fills it marks, and on a pressed toggle', () => {
    const deep = resolve('--focus-border-on-fill');
    expect(contrast(deep, resolve('--mm-green'))).toBe(3.62);
    expect(contrast(deep, resolve('--mm-red'))).toBe(3.05);
    expect(contrast(deep, resolve('--mm-chip-positive'))).toBe(13.57);
  });
});

/**
 * The selected row (the Vendors page's open vendor) is the on toggle's ground, `--mm-chip-positive`
 * inside a `--mm-green` border. Its text and its muted lines are held to the tint itself, and the
 * border to the 3:1 a boundary wants; a chip in the row is set on white, where the palette contract
 * above already holds its ink.
 */
describe('the selected row is legible on its tint', () => {
  const tint = resolve('--mm-chip-positive');

  for (const ink of ['--mm-black', '--mm-text-muted-on-beige']) {
    it(`${ink} is legible on the selected row`, () => {
      expect(contrast(inkOn(ink, tint), tint)).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  it('--mm-text-muted is not, so the row swaps it', () => {
    expect(contrast(inkOn('--mm-text-muted', tint), tint)).toBe(4.27);
  });

  it('the green border is 3.75:1 on the tint, past the 3:1 a boundary wants', () => {
    expect(contrast(resolve('--mm-green'), tint)).toBe(3.75);
  });
});
