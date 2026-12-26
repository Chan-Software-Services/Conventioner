import {
  computed,
  getCurrentScope,
  onScopeDispose,
  ref,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';

export interface FloorplanImageSource {
  key: string;
  fetch: () => Promise<Blob>;
}

export interface OpenFloorplanImage {
  url: string;
  pending: boolean;
  slow: boolean;
  failed: boolean;
}

export const IMAGE_WAIT_MS = 2000;

interface Held {
  url: string;
  fetching: Promise<string> | null;
  decoding: Promise<void> | null;
  decoded: boolean;
}

export function useFloorplanImages(
  sources: Ref<readonly FloorplanImageSource[]>,
  openKey: Ref<string | null | undefined>,
): { open: ComputedRef<OpenFloorplanImage>; urlOf: (key: string) => string } {
  const held = new Map<string, Held>();
  const changed = ref(0);
  const triedBehind = new Set<string>();
  let startedFor: string | null = null;
  const failedFor = ref<string | null>(null);
  const waitedFor = ref<string | null>(null);
  let wait: ReturnType<typeof setTimeout> | null = null;
  let behind = false;
  let gone = false;

  const sourceOf = (key: string | null | undefined) =>
    key ? sources.value.find((each) => each.key === key) : undefined;

  const touch = () => changed.value++;

  function ready(key: string): string {
    void changed.value;
    const image = held.get(key);
    return image?.decoded ? image.url : '';
  }

  function drop(key: string) {
    const image = held.get(key);
    if (!image) return;
    held.delete(key);
    if (image.url) URL.revokeObjectURL(image.url);
    touch();
  }

  function bytes(source: FloorplanImageSource): Promise<string> {
    let image = held.get(source.key);
    if (image?.url) return Promise.resolve(image.url);
    if (image?.fetching) return image.fetching;
    if (!image) {
      image = { url: '', fetching: null, decoding: null, decoded: false };
      held.set(source.key, image);
    }
    const mine = image;
    mine.fetching = source.fetch().then(
      (blob) => {
        if (gone || held.get(source.key) !== mine) throw new Error('dropped');
        mine.url = URL.createObjectURL(blob);
        mine.fetching = null;
        touch();
        return mine.url;
      },
      (error: unknown) => {
        if (held.get(source.key) === mine) held.delete(source.key);
        throw error;
      },
    );
    return mine.fetching;
  }

  async function load(source: FloorplanImageSource) {
    const { key } = source;
    try {
      const url = await bytes(source);
      const image = held.get(key);
      if (!image || image.url !== url) return;
      if (openKey.value !== key) return;
      if (!image.decoded) {
        image.decoding ??= decode(url).finally(() => (image.decoding = null));
        await image.decoding;
        if (held.get(key) !== image) return;
        image.decoded = true;
        touch();
      }
    } catch {
      if (gone) return;
      const image = held.get(key);
      if (image?.url && !image.decoded) drop(key);
      if (openKey.value === key && startedFor === key) failedFor.value = key;
    } finally {
      if (openKey.value === key) stopWaiting();
      fetchBehind();
    }
  }

  function decode(url: string): Promise<void> {
    const image = new Image();
    image.src = url;
    return image.decode();
  }

  function stopWaiting() {
    if (wait !== null) clearTimeout(wait);
    wait = null;
  }

  function openSettled(): boolean {
    const key = openKey.value;
    if (!sourceOf(key)) return true;
    return !!ready(key!) || failedFor.value === key;
  }

  async function fetchBehind() {
    if (behind) return;
    behind = true;
    try {
      while (!gone && openSettled()) {
        const next = sources.value.find(
          ({ key }) => key !== openKey.value && !held.has(key) && !triedBehind.has(key),
        );
        if (!next) return;
        triedBehind.add(next.key);
        try {
          await bytes(next);
        } catch {}
      }
    } finally {
      behind = false;
    }
  }

  function openNow() {
    if (gone) return;
    const key = openKey.value;
    const source = sourceOf(key);
    if (!key || !source) {
      fetchBehind();
      return;
    }
    if (startedFor === key) return;
    startedFor = key;
    triedBehind.add(key);
    if (ready(key)) {
      fetchBehind();
      return;
    }
    stopWaiting();
    wait = setTimeout(() => {
      wait = null;
      if (openKey.value === key) waitedFor.value = key;
    }, IMAGE_WAIT_MS);
    void load(source);
  }

  watch(
    openKey,
    () => {
      startedFor = null;
      failedFor.value = null;
      waitedFor.value = null;
      stopWaiting();
      openNow();
    },
    { immediate: true, flush: 'sync' },
  );

  watch(
    () => sources.value.map(({ key }) => key),
    (keys) => {
      const kept = new Set(keys);
      for (const key of [...held.keys()]) if (!kept.has(key)) drop(key);
      for (const key of [...triedBehind]) if (!kept.has(key)) triedBehind.delete(key);
      if (startedFor && !kept.has(startedFor)) startedFor = null;
      openNow();
      fetchBehind();
    },
    { flush: 'sync' },
  );

  if (getCurrentScope()) {
    onScopeDispose(() => {
      gone = true;
      stopWaiting();
      for (const key of [...held.keys()]) drop(key);
    });
  }

  const open = computed<OpenFloorplanImage>(() => {
    const key = openKey.value;
    const url = key ? ready(key) : '';
    const loading = !!key && !!sourceOf(key) && !url && failedFor.value !== key;
    const waited = !!key && waitedFor.value === key;
    return {
      url,
      pending: loading && !waited,
      slow: loading && waited,
      failed: !!key && failedFor.value === key && !url,
    };
  });

  return { open, urlOf: ready };
}
