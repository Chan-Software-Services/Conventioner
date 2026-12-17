/**
 * The design language's gate (`npm run lint:css`; `docs/design-system.md#what-keeps-this-true`).
 *
 * Every rule is an error in every file, and `lint:css` passes `--max-warnings 0` too: a warning on
 * old code lands on whichever later change touches the file. A legitimate value the patterns refuse
 * widens them; only a value that is not spacing carries a `stylelint-disable`, with its reason on
 * that declaration, and a disable with no reason or nothing to disable is refused too.
 *
 * A module rather than JSON (T82) so the spacing patterns are built once, from named parts, rather
 * than one 300-character regex written four times; `src/__tests__/spacingScale.test.ts` runs this
 * file over what it allows and refuses.
 */
import { fileURLToPath } from 'node:url';

/** The spacing scale's tokens, and the two lengths laid out beside it. */
const TOKEN = String.raw`var\(--(?:space-(?:1|2|3|4|6|8|12|hairline)|card-grid-gap|banner-h)\)`;
/** A phone's safe area: the room a notch or a home bar takes, with an optional fallback. */
const SAFE_AREA = String.raw`env\(safe-area-inset-(?:top|right|bottom|left)(?:,\s*(?:0|${TOKEN}))?\)`;
/** What a sum or a function may be made of: the scale and the safe area, never a bare number. */
const OPERAND = `(?:${TOKEN}|${SAFE_AREA})`;
/** A negated token, or a sum of tokens. `calc(var(--space-1) * 1.5)` is a raw 6px. */
const CALC = String.raw`calc\((?:-1 \* ${TOKEN}|${OPERAND}(?: \+ ${OPERAND})+)\)`;
/** The larger, the smaller or a clamp of the same: `max(var(--space-4), env(safe-area-inset-left))`. */
const COMPARE = String.raw`(?:max|min|clamp)\((?:0|${OPERAND}|${CALC})(?:,\s*(?:0|${OPERAND}|${CALC}))+\)`;
/** A CSS-wide keyword, which is the whole value or nothing. */
const KEYWORD = '(?:inherit|initial|unset|revert|revert-layer)';

/** A value of one or more terms, each set apart by whitespace (`0auto` is no value), or a keyword. */
const values = (...terms) => {
  const term = `(?:${terms.join('|')})`;
  return new RegExp(String.raw`^(?:${KEYWORD}|${term}(?:\s+${term})*)$`);
};

const SPACED = ['0', TOKEN, SAFE_AREA, CALC, COMPARE];
/** `auto` centres a margin; on a padding or a gap it is invalid. */
const MARGIN = values(...SPACED, 'auto');
/** A percentage padding keeps a box's proportions as it scales. */
const PADDING = values(...SPACED, String.raw`\d+(?:\.\d+)?%`);
const GAP = values(...SPACED);

const CUSTOM = String.raw`var\(--[a-z][a-z0-9-]*\)`;
const COLOUR_ATOM = `(?:${CUSTOM}|currentColor|transparent)`;
const COLOUR = String.raw`(?:${COLOUR_ATOM}|color-mix\(in srgb,\s*${COLOUR_ATOM}\s+\d+%,\s*${COLOUR_ATOM}\)|color-mix\(in srgb,\s*${COLOUR_ATOM},\s*${COLOUR_ATOM}\))`;
const GRADIENT = String.raw`linear-gradient\(to (?:top|bottom|left|right),\s*${COLOUR},\s*${COLOUR}\)`;
const LINE_WIDTH = String.raw`(?:0|\d+(?:\.\d+)?(?:px|pt)|thin|medium|thick)`;
const LINE_STYLE = '(?:none|hidden|solid|dashed|dotted|double)';

const COLOURED = values(COLOUR);
const PAINT = values(COLOUR, GRADIENT, 'none');
const GRAPHIC = values(COLOUR, 'none');
const LINE = values(COLOUR, LINE_WIDTH, LINE_STYLE);
const DECORATION = values(
  COLOUR,
  '(?:underline|overline|line-through|none)',
  '(?:solid|double|dotted|dashed|wavy)',
);

const SHADOW_TOKEN = String.raw`var\(--(?:shadow|focus-halo)[a-z-]*\)`;
const SHADOW = new RegExp(
  String.raw`^(?:${KEYWORD}|none|${SHADOW_TOKEN}(?:,\s*${SHADOW_TOKEN})*)$`,
);

const RADIUS_TOKEN = String.raw`var\(--radius-(?:control|card|pill|sheet|bubble)\)`;
const RADIUS = values('0', '50%', RADIUS_TOKEN, String.raw`calc\(${RADIUS_TOKEN} / \d+\)`);

const TEXT_TOKEN = String.raw`var\(--text-(?:xs|sm|md|lg|xl|2xl)\)`;
const FONT_SIZE = new RegExp(String.raw`^(?:${KEYWORD}|${TEXT_TOKEN})$`);

const COLOUR_FUNCTION = String.raw`/(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/`;

const COLOUR_PROPERTIES =
  String.raw`/^(?:color|(?:-webkit-)?text-fill-color|(?:background|caret|accent|stop|flood|lighting|scrollbar|text-emphasis)-color` +
  String.raw`|(?:outline|column-rule|text-decoration)-color` +
  String.raw`|border(?:-(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end))?-color)$/`;
const SIDES = String.raw`(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)`;

const SIZE_MESSAGE =
  'Use a scale token from base.css - --text-* for a size; a print rule sizes in pt, with a disable on its line that says so. See docs/design-system.md#type.';

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-html/vue'],
  plugins: ['stylelint-value-no-unknown-custom-properties'],
  reportDescriptionlessDisables: true,
  reportNeedlessDisables: true,
  rules: {
    'color-no-hex': [
      true,
      {
        message:
          'Use a --mm-* token from base.css. 351 hardcoded colours, nine reds for one semantic role, and a red that could not carry white text is how the product got here (E16/F02).',
      },
    ],
    'csstools/value-no-unknown-custom-properties': [
      true,
      {
        importFrom: [
          fileURLToPath(new URL('./src/assets/base.css', import.meta.url)),
          fileURLToPath(new URL('./src/assets/main.css', import.meta.url)),
          fileURLToPath(new URL('./src/assets/primitives.css', import.meta.url)),
        ],
      },
    ],
    'color-named': [
      'never',
      {
        message:
          "Use a --mm-* token from base.css, never a colour's name: white is --mm-white. See docs/design-system.md#what-keeps-this-true.",
      },
    ],
    'declaration-property-value-disallowed-list': [
      {
        '/./': [COLOUR_FUNCTION],
      },
      {
        message:
          'Use a --mm-* token from base.css, never rgb(), hsl() or another colour function. See docs/design-system.md#what-keeps-this-true.',
      },
    ],
    'declaration-property-value-allowed-list': [
      {
        '/^margin(-[a-z-]+)?$/': [MARGIN],
        '/^padding(-[a-z-]+)?$/': [PADDING],
        '/^(grid-)?(row-|column-)?gap$/': [GAP],
        [COLOUR_PROPERTIES]: [COLOURED],
        '/^(?:background|background-image|mask-image|border-image-source)$/': [PAINT],
        '/^(?:fill|stroke)$/': [GRAPHIC],
        [`/^(?:border|outline|border-${SIDES}|column-rule)$/`]: [LINE],
        '/^text-decoration$/': [DECORATION],
        '/^(?:box|text)-shadow$/': [SHADOW],
        '/^border-(?:radius|(?:top|bottom)-(?:left|right)-radius|(?:start|end)-(?:start|end)-radius)$/':
          [RADIUS],
        '/^font-size$/': [FONT_SIZE],
      },
      {
        message: (property, value) => {
          if (/^(margin|padding|(grid-)?(row-|column-)?gap)/.test(property)) {
            return `Use a --space-* token from base.css - or 0, --space-hairline, --card-grid-gap, --banner-h, a negated token or a sum of them in calc(), env(safe-area-inset-*), max()/min()/clamp() over them, auto on a margin, a percentage on a padding, or a CSS-wide keyword. See docs/design-system.md#spacing. (${property}: ${value})`;
          }
          if (/radius$/.test(property)) {
            return `Use a --radius-* token from base.css - or 0, 50% for a circle, calc() of a token over a number, or inherit. See docs/design-system.md#radius. (${property}: ${value})`;
          }
          if (/shadow$/.test(property)) {
            return `Use a --shadow-* token or a --focus-halo-* token from base.css, or none. See docs/design-system.md#elevation. (${property}: ${value})`;
          }
          if (property === 'font-size') return `${SIZE_MESSAGE} (${property}: ${value})`;
          return `Use a --mm-* colour token from base.css, currentColor, transparent, or color-mix() of those; a raw colour is how the product got to 351 of them. See docs/design-system.md#what-keeps-this-true. (${property}: ${value})`;
        },
      },
    ],
  },
  ignoreFiles: ['dist/**', 'node_modules/**', 'src/assets/base.css', 'src/assets/primitives.css'],
};
