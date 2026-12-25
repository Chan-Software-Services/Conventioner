import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  vendorPagePath,
} from './helpers/marketScreens';
import { ensureTestOrg, seedPublishedMarketWithAssignments } from './helpers/seeds';
import type { Page } from '@playwright/test';

/**
 * Every control renders in the product's own typeface (E15/F01/S01).
 *
 * `src/__tests__/everyControlRendersInOutfit.test.ts` proves the two halves of the rule exist in the
 * stylesheets - `body` names Outfit, and the controls inherit it. It cannot say what the browser
 * actually paints, which is what this does, because the bug it guards against was invisible in the
 * source: a `<button>` with no font rule looks fine in CSS and renders in Arial.
 *
 * Measured before the fix, across ten screens: **61 elements in Arial and 56 in Inter**, including
 * every field value and column header on the market plan.
 *
 * Two assertions, because `getComputedStyle().fontFamily` returns what the page DECLARED, not what
 * the browser painted. A page whose webfont 404s reports `Outfit` on every element and renders the
 * fallback, and a family name nothing defines - `'Outfit Regular'`, the exact bug this story fixes -
 * reports itself happily too. So the sweep also asks `document.fonts` whether the face it is being
 * told about actually loaded. Without that it is a guard with the hole it exists to close.
 *
 * The family assertion is deliberately "not a user-agent default" rather than a list of allowed
 * faces. A list would have to be updated by whoever adds a third one, and the thing worth catching
 * is not "an unexpected family" but "nobody chose this at all" - which is exactly what Arial at
 * 13.3333px means. `/login` gets the stricter check on top, per this story's third criterion.
 */

/**
 * The families a browser falls back to when nothing in the page chose one.
 *
 * `-apple-system` is here and is also the second entry in `body`'s stack, which is not a
 * contradiction: this matches the FIRST declared family, so reaching it means every named face
 * ahead of it was skipped.
 */
const USER_AGENT_DEFAULTS =
  /^(Arial|Helvetica|Times New Roman|Times|serif|sans-serif|-apple-system)$/;

/** The faces the product declares, so a sweep can confirm they are really there. */
const DECLARED_FACES = ['Outfit', 'Merge One'];

interface Rendered {
  family: string;
  size: string;
  text: string;
  tag: string;
}

/**
 * Every visible element that either carries its own text or is a control.
 *
 * Controls are included even when empty, because an empty `<input>` still renders its placeholder
 * and its typed value in whatever face it inherited - and the inputs were the whole finding.
 */
async function renderedFaces(page: Page): Promise<Rendered[]> {
  return page.evaluate(() => {
    const out: Rendered[] = [];
    document.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;

      const ownText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join(' ')
        .trim();
      const isControl = /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      if (!ownText && !isControl) return;

      out.push({
        family: cs.fontFamily.split(',')[0].replace(/["']/g, ''),
        size: cs.fontSize,
        text: (ownText || el.getAttribute('placeholder') || '').slice(0, 40),
        tag: el.tagName,
      });
    });
    return out;
  });
}

async function expectNoUserAgentFont(page: Page, screen: string): Promise<void> {
  const rendered = await renderedFaces(page);
  expect(rendered.length, `${screen} rendered nothing to check`).toBeGreaterThan(0);

  // The faces have to be real before their names mean anything - see the header. Only the faces
  // this screen's elements actually name: a browser loads a webfont when something uses it, so a
  // declared face no element on the screen uses is never loaded, and demanding it was demanding
  // that some unrelated element happen to be in the DOM (the hidden navigation drawer used to be).
  const named = DECLARED_FACES.filter((face) => rendered.some((r) => r.family === face));
  const missing = await page.evaluate(async (faces) => {
    await document.fonts.ready;
    return faces.filter((face) => !document.fonts.check(`16px "${face}"`));
  }, named);
  expect(missing, `${screen} names faces the browser never loaded`).toEqual([]);

  const fallenThrough = rendered
    .filter((r) => USER_AGENT_DEFAULTS.test(r.family))
    .map((r) => `${r.tag} "${r.text}" in ${r.family} at ${r.size}`);

  expect(fallenThrough, `${screen} has controls the product never styled`).toEqual([]);
}

test.describe('No element falls through to a user-agent font', () => {
  let marketId: string;
  let marketSlug: string;

  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const seeded = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    marketId = seeded.marketId;
    marketSlug = seeded.marketSlug;
  });

  /**
   * A market's screens want a stored user, or a bare `goto` lands on sign-in and this spec would
   * pass by having nothing to check. Same injection `date-display-timezone` and `market-pipeline`
   * use.
   */
  async function openTheSeededMarket(page: Page): Promise<void> {
    await page.goto('/login');
    await page.evaluate((user) => {
      localStorage.setItem('user', JSON.stringify(user));
    }, TEST_USER.email);
  }

  test('the sign-in screen, which is where the fallback was worst', async ({ page }) => {
    // Three typefaces and five control heights lived here: the mode tabs, both inputs and the Show
    // toggle were Arial, the submit button Outfit, the sign-out button Inter.
    await page.goto('/login');
    await expectNoUserAgentFont(page, '/login');

    // The story's third criterion, and stricter than the sweep: not merely "somebody chose a face"
    // but "the same face as the text around it". A control set to Merge One would pass the sweep.
    const mismatched = await page.evaluate(() => {
      const first = (el: Element) =>
        getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '');
      const page_ = first(document.body);
      return Array.from(document.querySelectorAll('button, input, select, textarea'))
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .filter((el) => first(el) !== page_)
        .map((el) => `${el.tagName}.${el.className.toString().split(' ')[0]} in ${first(el)}`);
    });
    expect(mismatched, 'a control on /login does not match the text around it').toEqual([]);
  });

  test('the markets list, the screen an organizer opens most', async ({ authenticatedPage }) => {
    await authenticatedPage.goto('/markets');
    await expect(authenticatedPage.getByTestId('markets-create-button')).toBeVisible({
      timeout: 10000,
    });

    await expectNoUserAgentFont(authenticatedPage, '/markets');
  });

  test('the market plan, where every field value was Inter', async ({ authenticatedPage }) => {
    await openTheSeededMarket(authenticatedPage);
    await authenticatedPage.goto(marketSetupPath(marketId, 'setup'));
    await expect(authenticatedPage.getByTestId('setup-dates-date-display-0')).toBeVisible({
      timeout: 10000,
    });

    await expectNoUserAgentFont(authenticatedPage, 'market setup');
  });

  test('the tables view, where a heading row sets Merge One on its children', async ({
    authenticatedPage,
  }) => {
    // This screen is why removing a component's `font-family` is not a blind find-and-replace:
    // a `RowGroup` sets Merge One on its heading, so `.section-heading-meta` - a <span> inside
    // it - has to opt back out. Twenty-four chips silently became headings when that declaration
    // was first removed, which is how the exception was found.
    await openTheSeededMarket(authenticatedPage);
    await authenticatedPage.goto(marketScreenPath(marketId, 'assignments'));
    await expect(authenticatedPage.getByTestId('tables-count-assigned')).toBeVisible({
      timeout: 10000,
    });

    await expectNoUserAgentFont(authenticatedPage, '/assignments');

    const metaFace = await authenticatedPage
      .getByTestId('tables-section-heading-meta')
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, ''));
    // The `RowGroup`'s heading, the <h3> around this chip, sets Merge One, so the chip opts back out.
    expect(metaFace, 'the section meta chip should not inherit the heading face').toBe('Outfit');
  });

  test('the vendor page, which no organizer login protects', async ({ page }) => {
    await page.goto(vendorPagePath(marketSlug));
    await expect(page.getByTestId('vendor-page-market-name')).toBeVisible({
      timeout: 10000,
    });

    await expectNoUserAgentFont(page, '/<slug>/vendor');
  });

  test("the market page, the market's own address for anyone", async ({ page }) => {
    // Its results are out and it has no public map, so its page is a notice (T469).
    await page.goto(marketPagePath(marketSlug));
    await expect(page.getByTestId('market-page-notice')).toBeVisible({ timeout: 10000 });

    await expectNoUserAgentFont(page, '/<slug>');
  });
});

test.describe('A heading draws its spaces from a face the app ships', () => {
  const WORDS = ['Harbour', 'Baseline', 'Market'];
  const SIZE_PX = 24;
  const SPACE_EM = 0.278;

  test('a heading is as wide behind any fallback font, and its line is the one its letters make', async ({
    page,
  }) => {
    await page.goto('/login');
    const drawn = await page.evaluate(
      async ({ words, sizePx }) => {
        const texts = {
          spaced: words.join(' '),
          unbroken: words.join('\u00a0'),
          ...Object.fromEntries(words.map((word, index) => [`word${index}`, word])),
        };
        const lettersAlone = new FontFace(
          'Merge One Letters',
          "url('/fonts/MergeOne-Regular.woff2')",
        );
        document.fonts.add(await lettersAlone.load());
        await document.fonts.load(`400 ${sizePx}px 'Merge One'`, Object.values(texts).join(''));

        const marker = (verticalAlign: string) => {
          const mark = document.createElement('span');
          Object.assign(mark.style, {
            display: 'inline-block',
            width: '1ex',
            height: '0',
            verticalAlign,
          });
          return mark;
        };
        const line = (text: string, families: string, lineHeight: string) => {
          const heading = document.createElement('h1');
          const letters = document.createElement('span');
          letters.textContent = text;
          const onTheBaseline = marker('baseline');
          const atTheMiddle = marker('middle');
          heading.append(letters, onTheBaseline, atTheMiddle);
          Object.assign(heading.style, {
            position: 'absolute',
            margin: '0',
            whiteSpace: 'nowrap',
            font: `400 ${sizePx}px / ${lineHeight} ${families}`,
          });
          document.body.append(heading);
          const box = heading.getBoundingClientRect();
          const measured = {
            width: letters.getBoundingClientRect().width,
            height: box.height,
            baseline: onTheBaseline.getBoundingClientRect().top - box.top,
            middle: atTheMiddle.getBoundingClientRect().top - box.top,
            ex: onTheBaseline.getBoundingClientRect().width,
          };
          heading.remove();
          return measured;
        };
        const lines = (families: string, lineHeight = 'normal') =>
          Object.fromEntries(
            Object.entries(texts).map(([name, text]) => [name, line(text, families, lineHeight)]),
          );
        return {
          serif: lines("'Merge One', serif"),
          monospace: lines("'Merge One', monospace"),
          spacedOut: lines("'Merge One', serif", '1.6'),
          lettersAlone: lines("'Merge One Letters', serif"),
          lettersAloneSpacedOut: lines("'Merge One Letters', serif", '1.6'),
        };
      },
      { words: WORDS, sizePx: SIZE_PX },
    );

    expect(drawn.serif.spaced.width).toBeGreaterThan(0);
    expect(drawn.monospace.spaced).toEqual(drawn.serif.spaced);
    expect(drawn.monospace.unbroken).toEqual(drawn.serif.unbroken);
    expect(drawn.serif.unbroken).toEqual(drawn.serif.spaced);

    const wordsAlone = WORDS.reduce((sum, _, index) => sum + drawn.serif[`word${index}`].width, 0);
    const eachSpacePx = (drawn.serif.spaced.width - wordsAlone) / (WORDS.length - 1);
    const withinAWholePixelAdvance = 0.5;
    expect(Math.abs(eachSpacePx - SPACE_EM * SIZE_PX)).toBeLessThanOrEqual(
      withinAWholePixelAdvance,
    );

    const lineOf = ({ height, baseline, middle, ex }: (typeof drawn.serif)[string]) => ({
      height,
      baseline,
      middle,
      ex,
    });
    expect(drawn.lettersAlone.word0.height).toBeGreaterThan(0);
    expect(lineOf(drawn.serif.word0)).toEqual(lineOf(drawn.lettersAlone.word0));
    expect(lineOf(drawn.serif.spaced)).toEqual(lineOf(drawn.lettersAlone.word0));
    expect(lineOf(drawn.spacedOut.word0)).toEqual(lineOf(drawn.lettersAloneSpacedOut.word0));
    expect(lineOf(drawn.spacedOut.spaced)).toEqual(lineOf(drawn.lettersAloneSpacedOut.word0));
  });
});
