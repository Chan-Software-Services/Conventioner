import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

export const choiceKey = (name: string) => `conventioner.layout.${name}`;

export function rememberedChoice(name: string, fallback: boolean): Ref<boolean> {
  const key = choiceKey(name);
  let start = fallback;
  try {
    const kept = localStorage.getItem(key);
    if (kept === '1' || kept === '0') start = kept === '1';
  } catch {}
  const choice = ref(start);
  watch(choice, (now) => {
    try {
      localStorage.setItem(key, now ? '1' : '0');
    } catch {}
  });
  return choice;
}

export const SHORTCUTS_WIDTH = '24rem';

export const besideTheFrameQuery = (frameWidth: string, margin: string) =>
  `(min-width: calc(${frameWidth} + 2 * (${SHORTCUTS_WIDTH} + 2 * ${margin})))`;

export function useRoomBesideTheFrame(): Ref<boolean> {
  const room = ref(false);
  let query: MediaQueryList | null = null;
  const read = () => {
    room.value = Boolean(query?.matches);
  };
  onMounted(() => {
    const tokens = getComputedStyle(document.documentElement);
    const frame = tokens.getPropertyValue('--workspace-max').trim();
    const margin = tokens.getPropertyValue('--space-4').trim();
    if (!frame || !margin || typeof window.matchMedia !== 'function') return;
    query = window.matchMedia(besideTheFrameQuery(frame, margin));
    query.addEventListener('change', read);
    read();
  });
  onBeforeUnmount(() => query?.removeEventListener('change', read));
  return room;
}
