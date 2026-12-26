import { computed, ref } from 'vue';

export interface FoldedGroup {
  key: string;
  rows: number;
}

export function useGroupFolds(groups: () => readonly FoldedGroup[], fold: number) {
  const unfolded = ref<ReadonlySet<string>>(new Set());

  const foldable = computed(() =>
    groups()
      .filter(({ rows }) => rows > fold)
      .map(({ key }) => key),
  );
  const offered = computed(() => foldable.value.length > 0);
  const allUnfolded = computed(() => foldable.value.every((key) => unfolded.value.has(key)));
  const rows = computed(() => groups().reduce((all, group) => all + group.rows, 0));

  const isUnfolded = (key: string) => unfolded.value.has(key);

  function setUnfolded(key: string, open: boolean): void {
    const next = new Set(unfolded.value);
    if (open) next.add(key);
    else next.delete(key);
    unfolded.value = next;
  }

  function toggleAll(): void {
    const open = !allUnfolded.value;
    for (const key of foldable.value) setUnfolded(key, open);
  }

  function reset(): void {
    unfolded.value = new Set();
  }

  return { allUnfolded, isUnfolded, offered, reset, rows, setUnfolded, toggleAll };
}
