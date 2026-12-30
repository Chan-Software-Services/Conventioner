import { nextTick, onBeforeUnmount, watch } from 'vue';
import { focusIsLost, restoreFocusInside } from '@/utils/useFocusStaysInside';

export function useFocusGoesBack(isOpen: () => boolean): void {
  let opener: HTMLElement | null = null;
  let openerDialog: Element | null = null;

  function returnFocus() {
    const target = opener;
    const dialog = openerDialog;
    opener = null;
    if (!target) return;
    void nextTick(() => {
      if (!focusIsLost()) return;
      if (target.isConnected) target.focus();
      else if (dialog) restoreFocusInside(dialog);
    });
  }

  onBeforeUnmount(() => {
    if (isOpen()) returnFocus();
  });

  watch(
    isOpen,
    (open, wasOpen) => {
      if (!open) {
        if (wasOpen) returnFocus();
        return;
      }
      const active = document.activeElement;
      opener = active instanceof HTMLElement && active !== document.body ? active : null;
      openerDialog = opener?.closest('[role="dialog"]') ?? null;
    },
    { immediate: true },
  );
}
