import { onMounted, onUnmounted, watch } from 'vue';

const FILLS_THE_WINDOW = 'fills-the-window';

let holders = 0;

export function useFillsTheWindow(when: () => boolean = () => true): void {
  let holding = false;

  function hold(wanted: boolean): void {
    if (wanted === holding) return;
    holding = wanted;
    holders += wanted ? 1 : -1;
    document.documentElement.classList.toggle(FILLS_THE_WINDOW, holders > 0);
  }

  onMounted(() => watch(when, hold, { immediate: true }));
  onUnmounted(() => hold(false));
}
