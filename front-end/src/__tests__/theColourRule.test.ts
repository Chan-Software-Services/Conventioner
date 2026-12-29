import { describe, expect, it } from 'vitest';
import { lookTokens } from '@/utils/organizationLook';
import { BASE_TOKENS } from './helpers/baseTokens';

const WHITE = '#ffffff';
const BLACK = '#000000';
const MM_BLACK = '#272323';
const BORDER = 'var(--mm-border)';

type Row = {
  fill: string;
  ink: string;
  hover: string;
  pressed: string;
  quiet: string;
  ground: string;
  groundLine: string;
  strip: string;
  edged: boolean;
  wordsInFill: boolean;
  signInFill: boolean;
};

const TABLE: Row[] = [
  {
    fill: '#000000',
    ink: WHITE,
    hover: '#141414',
    pressed: '#262626',
    quiet: '#b8b8b8',
    ground: '#f2f2f2',
    groundLine: '#d9d9d9',
    strip: '#4d4d4d',
    edged: false,
    wordsInFill: true,
    signInFill: true,
  },
  {
    fill: '#ffffff',
    ink: BLACK,
    hover: '#ebebeb',
    pressed: '#d9d9d9',
    quiet: '#474747',
    ground: '#ffffff',
    groundLine: BORDER,
    strip: '#b8b8b8',
    edged: true,
    wordsInFill: false,
    signInFill: false,
  },
  {
    fill: '#36826f',
    ink: WHITE,
    hover: '#327866',
    pressed: '#2e6f5e',
    quiet: '#ffffff',
    ground: '#edf4f2',
    groundLine: '#c9ddd8',
    strip: '#275e50',
    edged: false,
    wordsInFill: false,
    signInFill: true,
  },
  {
    fill: '#1d3557',
    ink: WHITE,
    hover: '#192e4c',
    pressed: '#162841',
    quiet: '#c0c6d0',
    ground: '#f1f3f5',
    groundLine: '#d4d9df',
    strip: '#617289',
    edged: false,
    wordsInFill: true,
    signInFill: true,
  },
  {
    fill: '#c8102e',
    ink: WHITE,
    hover: '#b80f2a',
    pressed: '#aa0e27',
    quiet: '#f7dee2',
    ground: '#fbeef0',
    groundLine: '#f4cfd5',
    strip: '#900c21',
    edged: false,
    wordsInFill: true,
    signInFill: true,
  },
  {
    fill: '#f2b705',
    ink: BLACK,
    hover: '#dfa805',
    pressed: '#ce9c04',
    quiet: '#443301',
    ground: '#fdf3d7',
    groundLine: '#f8d776',
    strip: '#ae8404',
    edged: true,
    wordsInFill: false,
    signInFill: false,
  },
  {
    fill: '#757575',
    ink: WHITE,
    hover: '#6c6c6c',
    pressed: '#636363',
    quiet: '#ffffff',
    ground: '#f3f3f3',
    groundLine: '#d8d8d8',
    strip: '#545454',
    edged: false,
    wordsInFill: false,
    signInFill: true,
  },
  {
    fill: '#767676',
    ink: BLACK,
    hover: '#818181',
    pressed: '#8b8b8b',
    quiet: '#020202',
    ground: '#f3f3f3',
    groundLine: '#d9d9d9',
    strip: '#555555',
    edged: false,
    wordsInFill: false,
    signInFill: true,
  },
  {
    fill: '#ffeb3b',
    ink: BLACK,
    hover: '#ebd836',
    pressed: '#d9c832',
    quiet: '#474211',
    ground: '#fff9c4',
    groundLine: BORDER,
    strip: '#b8a92a',
    edged: true,
    wordsInFill: false,
    signInFill: false,
  },
  {
    fill: '#ffff00',
    ink: BLACK,
    hover: '#ebeb00',
    pressed: '#d9d900',
    quiet: '#474700',
    ground: '#ffffb3',
    groundLine: BORDER,
    strip: '#b8b800',
    edged: true,
    wordsInFill: false,
    signInFill: false,
  },
  {
    fill: '#ff0000',
    ink: BLACK,
    hover: '#ff3636',
    pressed: '#ff4a4a',
    quiet: '#330000',
    ground: '#fff0f0',
    groundLine: '#ffcccc',
    strip: '#b80000',
    edged: false,
    wordsInFill: false,
    signInFill: true,
  },
  {
    fill: '#ededed',
    ink: BLACK,
    hover: '#dadada',
    pressed: '#c9c9c9',
    quiet: '#424242',
    ground: '#fafafa',
    groundLine: BORDER,
    strip: '#ababab',
    edged: true,
    wordsInFill: false,
    signInFill: false,
  },
];

const STEPS_TOWARD_THE_WORDS = ['#000000', '#ffffff', '#f2b705', '#ffeb3b', '#ffff00', '#ededed'];

function expectedTokens(row: Row): Record<string, string> {
  const edge = row.edged ? BORDER : 'transparent';
  const sign = row.signInFill ? row.fill : 'var(--mm-black)';
  return {
    '--brand-fill': row.fill,
    '--brand-fill-hover': row.hover,
    '--brand-fill-pressed': row.pressed,
    '--brand-ink': row.ink,
    '--brand-edge': edge,
    '--brand-line': row.edged ? edge : row.fill,
    '--brand-words': row.wordsInFill ? row.fill : 'var(--mm-black)',
    '--brand-sign': sign,
    '--brand-focus': row.ink,
    '--brand-strip': row.strip,
    '--bar-fill': row.fill,
    '--bar-edge': edge,
    '--bar-ink': row.ink,
    '--bar-ink-quiet': row.quiet,
    '--bar-ink-hover': row.ink,
    '--bar-hover-underline': 'underline',
    '--bar-shade': row.ink === WHITE ? 'var(--edge-shade-on-dark)' : 'var(--edge-shade)',
    '--bar-sign': row.ink,
    '--bar-halo-inset': `inset 0 0 0 2px ${row.ink}`,
    '--look-ground': row.ground,
    '--look-ground-line': row.groundLine,
    '--look-ground-quiet': 'var(--mm-text-muted-on-beige)',
  };
}

type Rgb = [number, number, number];

function rgb(colour: string): Rgb {
  return [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as Rgb;
}

function luminance(colour: string): number {
  const [r, g, b] = rgb(colour).map((value) => {
    const share = value / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function painted(value: string): string {
  if (value === 'var(--mm-black)') return MM_BLACK;
  if (value === 'transparent') return 'transparent';
  return value;
}

describe('the colour rule, over the spec’s twelve colours', () => {
  it.each(TABLE)('computes every token from $fill', (row) => {
    expect(lookTokens(row.fill)).toEqual(expectedTokens(row));
  });

  it.each(TABLE)(
    'reads on $fill at rest, hovered, pressed, on the quiet tab and on white',
    (row) => {
      const tokens = lookTokens(row.fill);
      const ink = tokens['--brand-ink'];
      for (const fill of ['--brand-fill', '--brand-fill-hover', '--brand-fill-pressed'] as const) {
        expect(contrast(ink, tokens[fill]), `ink on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(tokens['--bar-ink-quiet'], row.fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens['--brand-focus'], row.fill)).toBeGreaterThanOrEqual(3);
      expect(contrast(tokens['--bar-sign'], row.fill)).toBeGreaterThanOrEqual(3);
      for (const ground of [tokens['--look-ground'], WHITE]) {
        expect(contrast(painted(tokens['--brand-words']), ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(painted(tokens['--brand-sign']), ground)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it.each(TABLE)('steps hover and pressed on $fill away from the words, or toward them', (row) => {
    const tokens = lookTokens(row.fill);
    const towardTheWords = STEPS_TOWARD_THE_WORDS.includes(row.fill);
    const lighterThanRest = (token: string) => luminance(tokens[token]) > luminance(row.fill);
    for (const token of ['--brand-fill-hover', '--brand-fill-pressed']) {
      expect(lighterThanRest(token), token).toBe((row.ink === WHITE) === towardTheWords);
    }
    expect(contrast(row.fill, tokens['--brand-fill-hover'])).toBeGreaterThanOrEqual(1.1);
    expect(contrast(row.fill, tokens['--brand-fill-pressed'])).toBeGreaterThanOrEqual(1.2);
  });
});

const NINE_STEPS = [0, 32, 64, 96, 128, 159, 191, 223, 255];
const hex = (value: number) => value.toString(16).padStart(2, '0');
const GRID = NINE_STEPS.flatMap((r) =>
  NINE_STEPS.flatMap((g) => NINE_STEPS.map((b) => `#${hex(r)}${hex(g)}${hex(b)}`)),
);

describe('the colour rule, over a nine-step grid of every channel', () => {
  const lowest = (ratio: (tokens: Record<string, string>, fill: string) => number) =>
    Math.min(...GRID.map((fill) => ratio(lookTokens(fill), fill)));

  it('never reads an ink under 4.5 to 1, at rest, hovered or pressed, nor a quiet ink', () => {
    for (const fill of ['--brand-fill', '--brand-fill-hover', '--brand-fill-pressed']) {
      expect(
        lowest((t) => contrast(t['--brand-ink'], t[fill])),
        fill,
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(lowest((t, fill) => contrast(t['--bar-ink-quiet'], fill))).toBeGreaterThanOrEqual(4.5);
  });

  it('always tells a hovered button from one at rest, and a pressed one', () => {
    expect(lowest((t, fill) => contrast(fill, t['--brand-fill-hover']))).toBeGreaterThanOrEqual(
      1.1,
    );
    expect(lowest((t, fill) => contrast(fill, t['--brand-fill-pressed']))).toBeGreaterThanOrEqual(
      1.2,
    );
  });

  it('reads black words, quiet words and the refusal’s red at 4.5 to 1 on every ground', () => {
    const quietOnBeige = BASE_TOKENS.tokens['--mm-text-muted-on-beige']!;
    const share = Number(quietOnBeige.match(/([\d.]+)\)/)![1]);
    const quietOn = (ground: string) =>
      `#${rgb(ground)
        .map((value, i) => hex(Math.round(value * (1 - share) + rgb(MM_BLACK)[i] * share)))
        .join('')}`;
    const red = BASE_TOKENS.tokens['--mm-red']!;

    expect(lowest((t) => contrast(MM_BLACK, t['--look-ground']))).toBeGreaterThanOrEqual(4.5);
    expect(
      lowest((t) => contrast(quietOn(t['--look-ground']), t['--look-ground'])),
    ).toBeGreaterThanOrEqual(4.5);
    expect(lowest((t) => contrast(red, t['--look-ground']))).toBeGreaterThanOrEqual(4.5);
  });
});
