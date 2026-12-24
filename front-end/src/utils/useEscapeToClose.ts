import { onUnmounted, watch, type Ref } from 'vue';

const openCloses: Array<() => void> = [];

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  openCloses.at(-1)?.();
}

function stopTaking(close: () => void) {
  const at = openCloses.lastIndexOf(close);
  if (at !== -1) openCloses.splice(at, 1);
  if (!openCloses.length) window.removeEventListener('keydown', onKeydown);
}

export function useEscapeToClose(isOpen: Ref<boolean> | (() => boolean), close: () => void) {
  const take = () => close();

  watch(
    typeof isOpen === 'function' ? isOpen : () => isOpen.value,
    (open) => {
      if (open) {
        if (!openCloses.length) window.addEventListener('keydown', onKeydown);
        openCloses.push(take);
      } else {
        stopTaking(take);
      }
    },
    { immediate: true },
  );

  onUnmounted(() => stopTaking(take));
}
