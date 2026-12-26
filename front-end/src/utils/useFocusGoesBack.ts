import { nextTick, onBeforeUnmount, watch } from 'vue';

export function useFocusGoesBack(isOpen: () => boolean): void {
  let opener: HTMLElement | null = null;

  function returnFocus() {
    const target = opener;
    opener = null;
    if (!target) return;
    void nextTick(() => {
      const active = document.activeElement;
      if (target.isConnected && (!active || active === document.body)) target.focus();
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
    },
    { immediate: true },
  );
}
