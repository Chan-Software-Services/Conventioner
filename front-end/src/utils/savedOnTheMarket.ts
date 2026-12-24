import { ref, watch, type Ref } from 'vue';
import { isMarketChanged } from '@/utils/api';
import { useMarketStore } from '@/stores/market';
import { useAutosave } from '@/utils/useAutosave';
import type { Market } from '@/assets/types/datatypes';

export function useSavedOnTheMarket<T>(
  market: Ref<Market | null | undefined>,
  stored: (market: Market) => T[] | undefined,
  write: (marketId: string, value: T[], none: boolean) => Promise<{ list: T[]; none: boolean }>,
  failure: string,
  storedNone: (market: Market) => boolean = () => false,
) {
  const value = ref<T[]>([...((market.value && stored(market.value)) ?? [])]) as Ref<T[]>;
  const none = ref(Boolean(market.value && storedNone(market.value)));
  const error = ref('');
  let confirmed = { list: [...value.value], none: none.value };
  let clicks = 0;
  let changed = false;

  const autosave = useAutosave({
    delay: 0,
    takesBackOnFailure: true,
    send: async () => {
      const id = market.value?.id;
      if (!id) return;
      const carrying = clicks;
      changed = false;
      try {
        const written = await write(id, [...value.value], none.value);
        confirmed = { list: [...written.list], none: written.none };
        if (carrying === clicks) {
          value.value = [...written.list];
          none.value = written.none;
        }
      } catch (err: unknown) {
        changed = isMarketChanged(err);
        throw err;
      }
    },
    sendOnUnload: () => false,
    afterSave: () => {
      if (!autosave.unsaved.value) void useMarketStore().refresh();
    },
    afterRefusal: (sentence) => {
      const held = changed ? market.value : null;
      value.value = held ? [...(stored(held) ?? [])] : [...confirmed.list];
      none.value = held ? storedNone(held) : confirmed.none;
      error.value = sentence;
    },
    may: () => true,
    failure,
  });

  watch(
    () => market.value && stored(market.value),
    (held) => {
      if (!held || autosave.unsaved.value) return;
      value.value = [...held];
      confirmed = { ...confirmed, list: [...held] };
    },
  );
  watch(
    () => Boolean(market.value && storedNone(market.value)),
    (held) => {
      if (autosave.unsaved.value) return;
      none.value = held;
      confirmed = { ...confirmed, none: held };
    },
  );

  async function commit(next: T[], nextNone: boolean) {
    if (!market.value?.id) return;
    value.value = next;
    none.value = nextNone;
    error.value = '';
    clicks += 1;
    autosave.edited();
    await autosave.flush();
  }

  function save(next: T[]) {
    return commit(next, false);
  }

  function chooseNone() {
    return commit([], true);
  }

  return { value, none, error, save, chooseNone };
}
