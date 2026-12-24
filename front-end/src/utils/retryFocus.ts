import { onUnmounted, watch } from 'vue';
import { FOCUSABLE } from '@/utils/focusable';
import type { NotesUnread } from '@/utils/vendorNotes';

export function useRetryFocus(
  place: () => HTMLElement | null,
  unread: () => NotesUnread | null | undefined,
) {
  let waiting = false;

  function stopWaiting() {
    waiting = false;
    window.removeEventListener('keydown', onKeydown, true);
  }

  function onKeydown(event: KeyboardEvent) {
    if (!event.repeat) stopWaiting();
  }

  function wait() {
    waiting = true;
    place()?.focus({ preventScroll: true });
    window.addEventListener('keydown', onKeydown, true);
  }

  watch(
    unread,
    (now) => {
      if (!waiting || now?.why === 'waiting') return;
      const held = place();
      const reviewerStayed = held !== null && document.activeElement === held;
      stopWaiting();
      if (reviewerStayed) held.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    },
    { flush: 'post' },
  );

  onUnmounted(stopWaiting);

  return { wait, stopWaiting };
}
