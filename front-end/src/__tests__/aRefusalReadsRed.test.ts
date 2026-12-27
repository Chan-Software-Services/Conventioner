import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse as parseSfc } from 'vue/compiler-sfc';

function colourOf(file: string, selector: string): string | null {
  const { descriptor } = parseSfc(readFileSync(resolvePath(process.cwd(), 'src', file), 'utf8'));
  let colour: string | null = null;
  for (const style of descriptor.styles) {
    postcss.parse(style.content).walkRules((rule) => {
      if (rule.parent?.type !== 'root' || !rule.selectors.includes(selector)) return;
      rule.walkDecls('color', (decl) => {
        colour = decl.value;
      });
    });
  }
  return colour;
}

describe('a refusal', () => {
  const red = colourOf('views/VendorsView.vue', '.error-text');

  it('reads in red on the Vendors row', () => {
    expect(red).toBe('var(--mm-red)');
  });

  it.each([
    ['the Discord card', 'components/market/MarketDiscordCard.vue', '.discord-error'],
    [
      "Market Setup's failed plan save",
      'components/market/PlanSaveStatus.vue',
      '.plan-save-status--failed',
    ],
    [
      "Market Setup's refused plan save",
      'components/market/PlanSaveStatus.vue',
      '.plan-save-status--refused',
    ],
  ])('reads in the same red on %s', (_where, file, selector) => {
    expect(colourOf(file, selector)).toBe(red);
  });
});

describe('an invitation whose email could not be sent', () => {
  const file = 'components/InvitationSent.vue';

  it("reads in the warning's yellow, the ink that reaches AA on the dialog's white", () => {
    expect(colourOf(file, '.invite-not-emailed')).toBe('var(--mm-text-yellow)');
  });

  it("does not read in the sent line's green", () => {
    expect(colourOf(file, '.invite-sent')).toBe('var(--mm-text-green)');
    expect(colourOf(file, '.invite-not-emailed')).not.toBe(colourOf(file, '.invite-sent'));
  });
});
