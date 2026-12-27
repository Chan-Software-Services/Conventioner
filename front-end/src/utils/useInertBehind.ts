import { watch, onUnmounted, type Ref } from 'vue';

const markedBy = new Map<HTMLElement, number>();

const suppressedBy = new Map<HTMLElement, number>();

const HOLDS_STILL = 'holds-still';
let scrollHolders = 0;

const NOT_RENDERED = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT']);

export function useInertBehind(
  isOpen: Ref<boolean> | (() => boolean),
  partsOf: () => (HTMLElement | null)[],
  redrawnBehind: () => unknown = () => null,
): void {
  let marked: HTMLElement[] = [];
  let suppressed: HTMLElement[] = [];
  let holdsScroll = false;

  function holdTheScroll() {
    if (holdsScroll) return;
    holdsScroll = true;
    scrollHolders += 1;
    document.documentElement.classList.add(HOLDS_STILL);
  }

  function giveTheScrollBack() {
    if (!holdsScroll) return;
    holdsScroll = false;
    scrollHolders = Math.max(0, scrollHolders - 1);
    if (scrollHolders === 0) document.documentElement.classList.remove(HOLDS_STILL);
  }

  function letGo() {
    release();
    giveTheScrollBack();
  }

  function release() {
    for (const el of suppressed) {
      const holders = (suppressedBy.get(el) ?? 1) - 1;
      if (holders > 0) suppressedBy.set(el, holders);
      else suppressedBy.delete(el);
      if (holders === 0 && (markedBy.get(el) ?? 0) > 0) el.setAttribute('inert', '');
    }
    suppressed = [];

    for (const el of marked) {
      const count = (markedBy.get(el) ?? 1) - 1;
      if (count > 0) {
        markedBy.set(el, count);
        continue;
      }
      markedBy.delete(el);
      el.removeAttribute('inert');
    }
    marked = [];
  }

  function mark(el: HTMLElement) {
    const already = markedBy.get(el);
    if (already === undefined && !suppressedBy.has(el)) el.setAttribute('inert', '');
    markedBy.set(el, (already ?? 0) + 1);
    marked.push(el);
  }

  function apply() {
    release();
    const parts = partsOf().filter((el): el is HTMLElement => el instanceof HTMLElement);
    if (parts.length === 0) {
      giveTheScrollBack();
      return;
    }
    holdTheScroll();

    const spine = new Set<Element>();
    for (const part of parts) {
      for (let el: Element | null = part; el && el !== document.body; el = el.parentElement) {
        spine.add(el);
      }
    }

    for (const el of spine) {
      if (!(el instanceof HTMLElement) || !markedBy.has(el)) continue;
      el.removeAttribute('inert');
      suppressedBy.set(el, (suppressedBy.get(el) ?? 0) + 1);
      suppressed.push(el);
    }

    for (const part of parts) {
      for (let el: Element | null = part; el && el !== document.body; el = el.parentElement) {
        for (const sibling of el.parentElement?.children ?? []) {
          if (spine.has(sibling) || !(sibling instanceof HTMLElement)) continue;
          if (NOT_RENDERED.has(sibling.tagName)) continue;
          if (sibling.hasAttribute('inert') && !markedBy.has(sibling)) continue;
          mark(sibling);
        }
      }
    }
  }

  const openNow = typeof isOpen === 'function' ? isOpen : () => isOpen.value;
  watch(
    () => [openNow(), redrawnBehind(), ...partsOf()] as const,
    ([open]) => (open ? apply() : letGo()),
    { immediate: true, flush: 'post' },
  );

  onUnmounted(letGo);
}
