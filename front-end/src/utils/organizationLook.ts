import type { OrganizationLook } from '@/assets/types/datatypes';

export type BandKind = 'coloured' | 'white' | 'plain';

export function bandKind(look: OrganizationLook | null, logo: string | Blob | null): BandKind {
  if (look?.colour) return 'coloured';
  return look && logo ? 'white' : 'plain';
}

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const INK_BLACK = 'var(--mm-black)';
const BORDER = 'var(--mm-border)';
const DEEPEST_SHADE = 30;

const hex = (colour: Rgb) =>
  `#${colour.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

const rgb = (colour: string): Rgb => [
  parseInt(colour.slice(1, 3), 16),
  parseInt(colour.slice(3, 5), 16),
  parseInt(colour.slice(5, 7), 16),
];

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const share = channel / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const mix = (from: Rgb, toward: Rgb, percent: number): Rgb =>
  from.map((channel, i) =>
    Math.floor((channel * (100 - percent) + toward[i]! * percent + 50) / 100),
  ) as [number, number, number];

const percents = (from: number, to: number, step = 1): number[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const firstMix = (
  from: Rgb,
  toward: Rgb,
  steps: number[],
  wanted: (mixed: Rgb) => boolean,
): Rgb | undefined => steps.map((percent) => mix(from, toward, percent)).find(wanted);

function hoverAndPressed(fill: Rgb, ink: Rgb): { hover: Rgb; pressed: Rgb } {
  const step = (toward: Rgb, start: number, ratio: number) =>
    firstMix(fill, toward, percents(start, DEEPEST_SHADE), (m) => contrast(fill, m) >= ratio);
  const away = ink === WHITE ? BLACK : WHITE;
  const hover = step(away, 8, 1.1);
  const pressed = step(away, 15, 1.2);
  if (hover && pressed) return { hover, pressed };
  return { hover: step(ink, 8, 1.1)!, pressed: step(ink, 15, 1.2)! };
}

export function lookTokens(colour: string): Record<string, string> {
  const fill = rgb(colour);
  const ink = contrast(fill, WHITE) >= contrast(fill, BLACK) ? WHITE : BLACK;
  const { hover, pressed } = hoverAndPressed(fill, ink);
  const quiet = firstMix(ink, fill, percents(28, 0, -2), (m) => contrast(fill, m) >= 4.5)!;
  const ground =
    firstMix(WHITE, fill, percents(4, DEEPEST_SHADE), (m) => luminance(m) <= 0.9) ??
    mix(WHITE, fill, DEEPEST_SHADE);
  const groundLine = firstMix(WHITE, fill, percents(4, 100), (m) => luminance(m) <= 0.7);
  const strip = luminance(fill) < 0.06 ? mix(fill, WHITE, 30) : mix(fill, BLACK, 28);
  const faint = contrast(fill, ground) < 3;
  const edge = faint ? BORDER : 'transparent';
  const words = contrast(fill, ground) >= 4.5 ? colour : INK_BLACK;
  const sign = faint ? INK_BLACK : colour;
  const inkText = hex(ink);

  return {
    '--brand-fill': colour,
    '--brand-fill-hover': hex(hover),
    '--brand-fill-pressed': hex(pressed),
    '--brand-ink': inkText,
    '--brand-edge': edge,
    '--brand-line': faint ? edge : colour,
    '--brand-words': words,
    '--brand-sign': sign,
    '--brand-focus': inkText,
    '--brand-strip': hex(strip),
    '--bar-fill': colour,
    '--bar-edge': edge,
    '--bar-ink': inkText,
    '--bar-ink-quiet': hex(quiet),
    '--bar-ink-hover': inkText,
    '--bar-hover-underline': 'underline',
    '--bar-shade': ink === WHITE ? 'var(--edge-shade-on-dark)' : 'var(--edge-shade)',
    '--bar-sign': inkText,
    '--bar-halo-inset': `inset 0 0 0 2px ${inkText}`,
    '--look-ground': hex(ground),
    '--look-ground-line': groundLine ? hex(groundLine) : BORDER,
    '--look-ground-quiet': 'var(--mm-text-muted-on-beige)',
  };
}
