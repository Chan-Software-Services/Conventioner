import { onMounted, onUnmounted } from 'vue';

const FILLS_THE_WINDOW = 'fills-the-window';

let holders = 0;

export function useFillsTheWindow(): void {
  onMounted(() => {
    holders += 1;
    document.documentElement.classList.add(FILLS_THE_WINDOW);
  });
  onUnmounted(() => {
    holders = Math.max(0, holders - 1);
    if (holders === 0) document.documentElement.classList.remove(FILLS_THE_WINDOW);
  });
}
