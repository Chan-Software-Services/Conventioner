import { expect, type Page } from '@playwright/test';

const HALO = 'rgba(119, 116, 116, 0.35)';
const HALO_ON_DARK = 'rgba(255, 255, 255, 0.35)';

const BORDER = 'rgb(119, 116, 116)';
const BORDER_ON_FILL = 'rgb(7, 35, 28)';
const BORDER_WIDTH = '2px';

const BUTTONS = ".btn, .add-row, .drag-handle, .step-button, button, [role='button']";

const WORDS_SLACK = 24;

const MOST_PRESSES = 150;

interface Walk {
  failures: string[];
  checked: number;
  stops: number;
}

export interface SweepInPage {
  focusSweepLook: (el: Element) => string;
  focusSweepClipper: (wearer: Element) => string | null;
  focusSweepJudge: (looks: Looks) => Verdict | null;
  focusSweepName: (el: Element) => string;
}

interface Looks {
  halo: string;
  haloOnDark: string;
  border: string;
  borderOnFill: string;
  borderWidth: string;
  buttons: string;
  wordsSlack: number;
}

export const LOOKS: Looks = {
  halo: HALO,
  haloOnDark: HALO_ON_DARK,
  border: BORDER,
  borderOnFill: BORDER_ON_FILL,
  borderWidth: BORDER_WIDTH,
  buttons: BUTTONS,
  wordsSlack: WORDS_SLACK,
};

interface Verdict {
  id: string;
  name: string;
  problems: string[] | null;
}

export async function installTheSweep(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sweep = window as unknown as SweepInPage;
    sweep.focusSweepClipper = (wearer) => {
      const worn = getComputedStyle(wearer);
      const reach = Math.max(
        0,
        worn.outlineStyle === 'none'
          ? 0
          : parseFloat(worn.outlineWidth) + parseFloat(worn.outlineOffset),
        ...worn.boxShadow
          .split(/,(?![^(]*\))/)
          .filter((ring) => !ring.includes('inset'))
          .map((ring) => Number(ring.match(/0px 0px 0px ([\d.]+)px/)?.[1] ?? 0)),
      );
      if (reach === 0) return null;
      const halo = wearer.getBoundingClientRect();
      const holdsWhatIsPlaced = (b: CSSStyleDeclaration) =>
        [b.transform, b.translate, b.rotate, b.scale, b.perspective].some((v) => v !== 'none') ||
        b.filter !== 'none' ||
        b.backdropFilter !== 'none' ||
        /transform|translate|rotate|scale|perspective|filter/.test(b.willChange) ||
        /layout|paint|strict|content/.test(b.contain) ||
        /size/.test(b.containerType);
      let child: Element = wearer;
      for (let box = wearer.parentElement; box && box !== document.body; box = box.parentElement) {
        const placed = getComputedStyle(child).position;
        const b = getComputedStyle(box);
        if (placed === 'fixed' && !holdsWhatIsPlaced(b)) continue;
        if (placed === 'absolute' && b.position === 'static' && !holdsWhatIsPlaced(b)) continue;
        child = box;
        if (b.overflowX === 'visible' && b.overflowY === 'visible') continue;
        const edge = box.getBoundingClientRect();
        const cut = [
          halo.left - reach < edge.left + parseFloat(b.borderLeftWidth) - 0.5,
          halo.right + reach > edge.right - parseFloat(b.borderRightWidth) + 0.5,
          halo.top - reach < edge.top + parseFloat(b.borderTopWidth) - 0.5,
          halo.bottom + reach > edge.bottom - parseFloat(b.borderBottomWidth) + 0.5,
        ];
        if (cut.some(Boolean)) {
          const name = box.tagName.toLowerCase() + (box.className ? `.${box.className}` : '');
          const sides = ['left', 'right', 'top', 'bottom'].filter((_, i) => cut[i]).join(' ');
          return `${name} (overflow ${b.overflowX} ${b.overflowY}), at its ${sides}`;
        }
      }
      return null;
    };
    sweep.focusSweepJudge = (looks) => {
      const { halo, haloOnDark, border, borderOnFill, borderWidth, buttons, wordsSlack } = looks;
      const { focusSweepLook: look, focusSweepClipper: clipper } = sweep;
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
      }
      el.dataset.focusWalkId ??= String(Math.random());
      const id = el.dataset.focusWalkId;
      const name = sweep.focusSweepName(el);
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return { id, name, problems: null };

      const problems: string[] = [];
      const isField =
        el.matches('textarea, select') ||
        (el.matches('input') &&
          !el.matches('[type=button], [type=submit], [type=reset], [type=image], [type=file]'));
      if (isField) {
        let node: Element | null = el;
        for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
          const atRest = (node as HTMLElement).dataset.lookAtRest;
          const now = look(node);
          if (atRest === undefined) {
            if (depth === 0 && !now.startsWith('none |')) problems.push(`a field drew ${now}`);
            continue;
          }
          if (now !== atRest) {
            const which = depth === 0 ? 'the field' : `the box ${depth} up`;
            problems.push(`${which} changed on focus: ${atRest} -> ${now}`);
          }
        }
        return { id, name, problems };
      }

      const s = getComputedStyle(el);
      const fillUnder = (from: Element | null): number[] => {
        for (let node = from; node; node = node.parentElement) {
          const fill = getComputedStyle(node)
            .backgroundColor.match(/[\d.]+/g)
            ?.map(Number);
          if (fill && (fill[3] ?? 1) > 0.5) return fill;
        }
        return [255, 255, 255];
      };
      const isText = (w: CSSStyleDeclaration): boolean =>
        (w.backgroundColor.match(/[\d.]+/g)?.map(Number)[3] ?? 1) === 0 &&
        ['top', 'right', 'bottom', 'left'].every(
          (side) => parseFloat(w.getPropertyValue(`border-${side}-width`)) === 0,
        );
      const runsPastWords = (w: CSSStyleDeclaration): number | null => {
        const atLeast = parseFloat(w.minWidth) || 0;
        if (!isText(w) || box.width <= atLeast + 0.5) return null;
        const words = document.createRange();
        words.selectNodeContents(el);
        const room =
          box.width -
          parseFloat(w.paddingLeft) -
          parseFloat(w.paddingRight) -
          words.getBoundingClientRect().width;
        return room > wordsSlack ? room : null;
      };
      const joinedSides = (node: Element): { left: boolean; right: boolean } => {
        const sides = { left: false, right: false };
        if (!node.matches('.segmented__option')) return sides;
        const edges = node.getBoundingClientRect();
        for (const next of [node.previousElementSibling, node.nextElementSibling]) {
          if (!next?.matches('.segmented__option')) continue;
          const them = next.getBoundingClientRect();
          if (Math.abs(them.top - edges.top) > 0.5) continue;
          if (Math.abs(them.right - edges.left) <= 0.5) sides.left = true;
          if (Math.abs(them.left - edges.right) <= 0.5) sides.right = true;
        }
        return sides;
      };
      const squareCorners = (w: CSSStyleDeclaration, node?: Element): string | null => {
        const joined = node ? joinedSides(node) : { left: false, right: false };
        const corners = [
          { radius: w.borderTopLeftRadius, joined: joined.left },
          { radius: w.borderTopRightRadius, joined: joined.right },
          { radius: w.borderBottomRightRadius, joined: joined.right },
          { radius: w.borderBottomLeftRadius, joined: joined.left },
        ];
        return corners.some((corner) => parseFloat(corner.radius) === 0 && !corner.joined)
          ? corners.map((corner) => corner.radius).join(' ')
          : null;
      };

      if (el.matches(buttons)) {
        const atRest = el.dataset.sizeAtRest;
        const now = `${Math.round(box.width)}x${Math.round(box.height)}`;
        if (atRest !== undefined && atRest !== now) {
          problems.push(`focus resized a button: ${atRest} -> ${now}`);
        }
        if (s.boxShadow.includes(halo) || s.boxShadow.includes(haloOnDark)) {
          problems.push(`a button wore the halo: box-shadow ${s.boxShadow}`);
        }
        if (el instanceof SVGElement) {
          const drawn = el.querySelector('[data-focus-border]');
          const d = drawn && getComputedStyle(drawn);
          if (!d || d.display === 'none' || d.visibility !== 'visible') {
            problems.push('a drawn button drew no focus border: no data-focus-border shape shows');
            return { id, name, problems };
          }
          const effect = d.getPropertyValue('vector-effect');
          if (d.strokeWidth !== borderWidth || effect !== 'non-scaling-stroke') {
            problems.push(
              `a drawn button's border is not ${borderWidth} on the screen: ` +
                `stroke-width ${d.strokeWidth}, vector-effect ${effect}`,
            );
          }
          if (d.stroke !== borderOnFill) {
            problems.push(
              `a drawn button's border is ${d.stroke}, where ${borderOnFill} would show`,
            );
          }
          return { id, name, problems };
        }
        const draws = (node: Element) => {
          const n = getComputedStyle(node);
          return n.outlineStyle === 'solid' && n.outlineWidth === borderWidth;
        };
        let wearer: Element | null = el;
        for (let up = 0; wearer && !draws(wearer) && up < 4; up++) wearer = wearer.parentElement;
        if (!wearer || !draws(wearer)) {
          problems.push(`a button drew no focus border: outline ${s.outlineStyle}`);
          return { id, name, problems };
        }
        const w = getComputedStyle(wearer);
        const width = parseFloat(borderWidth);
        const offset = parseFloat(w.outlineOffset);
        if (offset !== -width && !(offset === width && isText(w))) {
          problems.push(`a button's border is not on its edge: offset ${w.outlineOffset}`);
        }
        const linear = (v: number) =>
          v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
        const luminance = (c: number[]) =>
          0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
        const contrast = (a: number[], b: number[]) => {
          const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
          return (hi + 0.05) / (lo + 0.05);
        };
        const grey = border.match(/[\d.]+/g)!.map(Number);
        const hidden =
          contrast(grey, fillUnder(wearer)) < 3 ||
          (w.borderTopColor === border && parseFloat(w.borderTopWidth) > 0);
        const wanted = hidden ? borderOnFill : border;
        if (w.outlineColor !== wanted) {
          problems.push(`a button's border is ${w.outlineColor}, where ${wanted} would show`);
        }
        const square = squareCorners(w, wearer);
        if (square) problems.push(`a border with square corners: border-radius ${square}`);
        const clippedBy = clipper(wearer);
        if (clippedBy) problems.push(`a border cut off by ${clippedBy}`);
        const reach = offset + width;
        const edges = wearer.getBoundingClientRect();
        if (
          reach > 0 &&
          (edges.left - reach < 0 ||
            edges.top - reach < 0 ||
            edges.right + reach > document.documentElement.clientWidth ||
            edges.bottom + reach > window.innerHeight)
        ) {
          problems.push('a border runs off the window');
        }
        if (wearer === el) {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const words = document.createRange();
          for (let node = walker.nextNode(); offset < 0 && node; node = walker.nextNode()) {
            if (node.parentElement?.closest('.visually-hidden')) continue;
            words.selectNodeContents(node);
            const held = words.getBoundingClientRect();
            let { left, right } = held;
            for (let cut = node.parentElement; cut && cut !== el; cut = cut.parentElement) {
              if (getComputedStyle(cut).overflowX === 'visible') continue;
              const edge = cut.getBoundingClientRect();
              left = Math.max(left, edge.left);
              right = Math.min(right, edge.right);
            }
            if (
              right > left &&
              (left < box.left + width - 0.5 || right > box.right - width + 0.5)
            ) {
              problems.push('a button draws its border over its words');
              break;
            }
          }
          const past = runsPastWords(w);
          if (past)
            problems.push(`a text button's border runs ${Math.round(past)}px past its words`);
        }
        return { id, name, problems };
      }

      if (s.outlineStyle !== 'none' && s.outlineWidth !== '0px') {
        problems.push(`a control drew an outline: ${s.outlineStyle} ${s.outlineWidth}`);
      }
      const ground = fillUnder(el.parentElement);
      const dark = 0.2126 * ground[0] + 0.7152 * ground[1] + 0.0722 * ground[2] < 96;
      const wanted = dark ? haloOnDark : halo;
      const wears = (node: Element) => getComputedStyle(node).boxShadow.includes(wanted);
      let worn = wears(el);
      for (
        let node = el.parentElement, up = 1;
        !worn && s.boxShadow === 'none' && node && up <= 4;
        node = node.parentElement, up++
      ) {
        worn = wears(node);
      }
      if (!worn) {
        const which = dark ? 'halo for a dark ground' : 'halo';
        problems.push(`a control drew no ${which}: box-shadow ${s.boxShadow}`);
        return { id, name, problems };
      }

      let wearer: Element = el;
      while (!wears(wearer) && wearer.parentElement) wearer = wearer.parentElement;
      const w = getComputedStyle(wearer);
      const square = squareCorners(w);
      if (square) problems.push(`a halo with square corners: border-radius ${square}`);
      const clippedBy = clipper(wearer);
      if (clippedBy) problems.push(`a halo cut off by ${clippedBy}`);
      if (wearer === el) {
        const past = runsPastWords(w);
        if (past) problems.push(`a text control's halo runs ${Math.round(past)}px past its words`);
      }
      return { id, name, problems };
    };
    sweep.focusSweepName = (el) =>
      el.tagName.toLowerCase() +
      (el instanceof HTMLElement && el.dataset.testid ? `[data-testid=${el.dataset.testid}]` : '') +
      (typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).join('.')}`
        : '');
    sweep.focusSweepLook = (el) => {
      const s = getComputedStyle(el);
      return [
        s.outlineStyle === 'none'
          ? 'none'
          : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
        s.boxShadow,
        s.borderTopColor,
        s.borderRightColor,
        s.borderBottomColor,
        s.borderLeftColor,
        s.backgroundColor,
      ].join(' | ');
    };
  });
}

export async function rememberFieldsAtRest(page: Page): Promise<number> {
  await installTheSweep(page);
  return page.evaluate(async (buttons) => {
    const sweep = window as unknown as SweepInPage;
    (document.activeElement as HTMLElement | null)?.blur();
    await new Promise<void>((drawn) =>
      requestAnimationFrame(() => requestAnimationFrame(() => drawn())),
    );
    for (const button of document.querySelectorAll<HTMLElement>(buttons)) {
      const box = button.getBoundingClientRect();
      button.dataset.sizeAtRest = `${Math.round(box.width)}x${Math.round(box.height)}`;
    }
    for (const field of document.querySelectorAll('input, textarea, select')) {
      let el: Element | null = field;
      for (let depth = 0; el && depth < 3; depth++, el = el.parentElement) {
        (el as HTMLElement).dataset.lookAtRest = sweep.focusSweepLook(el);
      }
    }
    const stops =
      'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>(stops)).filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && !el.closest('[inert]') && !el.matches(':disabled');
    }).length;
  }, BUTTONS);
}

export async function walkByTab(page: Page, state: string): Promise<Omit<Walk, 'stops'>> {
  const failures: string[] = [];
  let checked = 0;
  const seen = new Set<string>();
  for (let press = 0; press < MOST_PRESSES; press++) {
    await page.keyboard.press('Tab');
    const verdict = await page.evaluate(
      (looks) => (window as unknown as SweepInPage).focusSweepJudge(looks),
      LOOKS,
    );
    if (!verdict) continue;
    if (seen.has(verdict.id)) break;
    seen.add(verdict.id);
    if (!verdict.problems) continue;
    checked++;
    for (const problem of verdict.problems) failures.push(`${state}: ${verdict.name}: ${problem}`);
  }
  return { failures, checked };
}

export async function walkTheMenus(page: Page, state: string): Promise<string[]> {
  const failures: string[] = [];
  const buttons = page.locator("[aria-haspopup='menu']:visible:not(:disabled)");
  const count = await buttons.count();
  for (let b = 0; b < count; b++) {
    const button = buttons.nth(b);
    if (await button.evaluate((el) => !!el.closest('[inert]'))) continue;
    if ((await button.getAttribute('aria-expanded')) === 'true') await button.click();
    await button.focus();
    await page.keyboard.press('Enter');
    const menuId = await button.getAttribute('aria-controls');
    const opener = await button.evaluate((el) =>
      (window as unknown as SweepInPage).focusSweepName(el),
    );
    const menu = page.locator(`[id='${menuId}']`);
    await expect(menu, `${state}: a menu did not open from the keyboard`).toBeVisible();
    const items = await menu.locator("[role='menuitem']").count();
    for (let i = 0; i < items; i++) {
      const focus = await menu.evaluate((list) => {
        const el = document.activeElement;
        return {
          onAnItem: !!el && list.contains(el) && el.matches("[role='menuitem']"),
          name: el ? (window as unknown as SweepInPage).focusSweepName(el) : 'nothing',
        };
      });
      if (!focus.onAnItem) {
        failures.push(
          `${state}: the menu ${menuId}, opened by ${opener}, left item ${i + 1} unfocused: ` +
            `focus is on ${focus.name}`,
        );
        await page.keyboard.press('ArrowDown');
        continue;
      }
      const verdict = await page.evaluate(
        (looks) => (window as unknown as SweepInPage).focusSweepJudge(looks),
        LOOKS,
      );
      if (!verdict?.problems) {
        failures.push(`${state}: a menu's ${focus.name} drew no box to judge`);
      } else {
        for (const problem of verdict.problems) {
          failures.push(`${state}: a menu's ${verdict.name}: ${problem}`);
        }
      }
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
  return failures;
}

export async function windowsFocused(page: Page, state: string): Promise<string[]> {
  return page.evaluate((state) => {
    const failures: string[] = [];
    const windows = [...document.querySelectorAll<HTMLElement>("[role='dialog'][tabindex='-1']")];
    const onTop = windows.some((win) => !win.closest('[inert]'));
    for (const win of windows) {
      if (onTop && win.closest('[inert]')) continue;
      win.focus();
      if (!win.matches(':focus-visible')) {
        failures.push(`${state}: a dialog window was focused, but not as a keyboard user's`);
        continue;
      }
      const s = getComputedStyle(win);
      if (s.outlineStyle !== 'none' && s.outlineWidth !== '0px') {
        failures.push(
          `${state}: a dialog window drew an outline: ${s.outlineStyle} ${s.outlineWidth}`,
        );
      }
    }
    return failures;
  }, state);
}
