import { computed, nextTick, ref, type Ref } from 'vue';

export function useFold<T>(
  items: () => readonly T[],
  fold: () => number | undefined,
  unfolded: Ref<boolean> = ref(false),
) {
  const list = ref<HTMLElement>();
  const button = ref<HTMLButtonElement>();

  const rest = computed(() => {
    const size = fold();
    return size === undefined ? 0 : Math.max(items().length - size, 0);
  });
  const shown = computed(() =>
    rest.value && !unfolded.value ? items().slice(0, fold()) : items(),
  );

  const rowTabindex = (index: number) => (index === fold() ? -1 : undefined);

  async function toggle(): Promise<void> {
    const unfolding = !unfolded.value;
    unfolded.value = unfolding;
    await nextTick();
    if (unfolding) (list.value?.children[fold()!] as HTMLElement | undefined)?.focus();
    else button.value?.scrollIntoView({ block: 'center' });
  }

  return { button, list, rest, rowTabindex, shown, toggle, unfolded };
}
