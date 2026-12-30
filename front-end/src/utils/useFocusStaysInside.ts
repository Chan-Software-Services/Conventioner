import { watch, type Ref } from 'vue';

const OPENER_GONE = 'focus-opener-gone';

export function restoreFocusInside(dialog: Element): void {
  dialog.dispatchEvent(new CustomEvent(OPENER_GONE));
}

export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

export function useFocusStaysInside(
  windowEl: Ref<HTMLElement | null>,
  safeControls: () => HTMLElement[],
  focusInside: () => unknown,
): void {
  function nearestFirst(held: HTMLElement, removal: MutationRecord): HTMLElement[] {
    if (held.isConnected) return [held];
    const { previousSibling, target } = removal;
    const anchor = previousSibling?.isConnected ? previousSibling : target;
    if (!anchor.isConnected) return [];
    const controls = safeControls();
    const after = controls.filter((control) => follows(anchor, control, anchor === target));
    const before = controls.filter((control) => !after.includes(control)).reverse();
    return [...after, ...before];
  }

  function restore(dialog: HTMLElement, held: HTMLElement, removal: MutationRecord) {
    if (!dialog.isConnected || !focusIsLost()) return;
    for (const control of nearestFirst(held, removal)) {
      control.focus();
      if (document.activeElement === control) return;
    }
    void focusInside();
  }

  watch(
    windowEl,
    (dialog, _, onCleanup) => {
      if (!dialog) return;
      const active = document.activeElement;
      let held = active instanceof HTMLElement && dialog.contains(active) ? active : null;
      let lastRemoval: MutationRecord | null = null;

      function hold(event: FocusEvent) {
        held = event.target as HTMLElement;
      }

      function restoreAfterOpenerWent() {
        if (held && lastRemoval && took(lastRemoval, held)) restore(dialog!, held, lastRemoval);
      }

      const observer = new MutationObserver((records) => {
        const removal = records.find((record) => took(record, held));
        const lost = held;
        if (!removal || !lost) return;
        lastRemoval = removal;
        requestAnimationFrame(() => restore(dialog, lost, removal));
      });
      dialog.addEventListener('focusin', hold);
      dialog.addEventListener(OPENER_GONE, restoreAfterOpenerWent);
      observer.observe(dialog, { childList: true, subtree: true });
      onCleanup(() => {
        observer.disconnect();
        dialog.removeEventListener('focusin', hold);
        dialog.removeEventListener(OPENER_GONE, restoreAfterOpenerWent);
      });
    },
    { flush: 'post' },
  );
}

function took(removal: MutationRecord, held: HTMLElement | null): boolean {
  return [...removal.removedNodes].some((node) => node.contains(held));
}

function follows(anchor: Node, control: HTMLElement, within: boolean): boolean {
  const position = anchor.compareDocumentPosition(control);
  if (!(position & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  return within || !(position & Node.DOCUMENT_POSITION_CONTAINED_BY);
}
