import { computed, getCurrentScope, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { getApiErrorMessage } from '@/utils/api';

export type ReadPhase =
  'empty' | 'loading' | 'ready' | 'refreshing' | 'failed' | 'refresh_failed' | 'missing';

export interface ReadState<K, T> {
  key: K | null;
  phase: ReadPhase;
  data: T | null;
  sentence: string;
  readAt: number | null;
  asked: number;
  holding: number;
}

export type ReadEvent<K, T> =
  | { kind: 'key'; key: K | null; lazy: boolean }
  | { kind: 'ask' }
  | { kind: 'answer'; asked: number; data: T; at: number }
  | { kind: 'failure'; asked: number; sentence: string; missing: boolean }
  | { kind: 'hold' }
  | { kind: 'release'; key: K }
  | { kind: 'adopt'; key: K; change: (data: T) => T };

function sameKey(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((one, i) => Object.is(one, b[i]));
}

function asking<K, T>(state: ReadState<K, T>): ReadState<K, T> {
  const asked = state.asked + 1;
  switch (state.phase) {
    case 'empty':
      return state.key === null ? state : { ...state, phase: 'loading', asked };
    case 'ready':
      return { ...state, phase: 'refreshing', asked };
    case 'refresh_failed':
      return { ...state, phase: 'refreshing', asked };
    case 'failed':
    case 'missing':
      return { ...state, phase: 'loading', sentence: '', asked };
    case 'loading':
    case 'refreshing':
      return { ...state, asked };
  }
}

export function readStep<K, T>(state: ReadState<K, T>, event: ReadEvent<K, T>): ReadState<K, T> {
  switch (event.kind) {
    case 'key': {
      if (sameKey(event.key, state.key)) return state;
      const cleared = {
        key: event.key,
        data: null,
        sentence: '',
        readAt: null,
        holding: 0,
        asked: state.asked + 1,
      };
      if (event.key === null || event.lazy) return { ...cleared, phase: 'empty' };
      return { ...cleared, phase: 'loading' };
    }
    case 'ask':
      return state.holding > 0 ? state : asking(state);
    case 'answer':
      if (event.asked !== state.asked || state.holding > 0) return state;
      if (state.phase !== 'loading' && state.phase !== 'refreshing') return state;
      return { ...state, phase: 'ready', data: event.data, readAt: event.at, sentence: '' };
    case 'failure':
      if (event.asked !== state.asked || state.holding > 0) return state;
      if (state.phase !== 'loading' && state.phase !== 'refreshing') return state;
      if (event.missing) {
        return { ...state, phase: 'missing', data: null, readAt: null, sentence: '' };
      }
      return {
        ...state,
        phase: state.phase === 'loading' ? 'failed' : 'refresh_failed',
        sentence: event.sentence,
      };
    case 'hold':
      return state.key === null ? state : { ...state, holding: state.holding + 1 };
    case 'release': {
      if (!sameKey(event.key, state.key) || state.holding === 0) return state;
      const released = { ...state, holding: state.holding - 1 };
      return released.holding > 0 ? released : asking(released);
    }
    case 'adopt': {
      if (!sameKey(event.key, state.key) || state.data === null) return state;
      if (state.phase === 'ready' || state.phase === 'refresh_failed') {
        return { ...state, data: event.change(state.data) };
      }
      if (state.phase === 'refreshing') {
        const asked = state.holding === 0 ? state.asked + 1 : state.asked;
        return { ...state, data: event.change(state.data), asked };
      }
      return state;
    }
  }
}

export interface ServerReadOptions<T, K> {
  failure: string;
  refreshFailure?: string;
  missing?: (error: unknown) => boolean;
  lazy?: boolean;
  landed?: (data: T, key: K) => void;
  gone?: (key: K) => void;
}

export type WriteOutcome<R> =
  { kind: 'ok'; answer: R } | { kind: 'failed'; error: unknown } | { kind: 'left' };

export interface ServerRead<K, T> {
  key: Readonly<Ref<K | null>>;
  phase: Readonly<Ref<ReadPhase>>;
  data: Readonly<Ref<T | null>>;
  sentence: Readonly<Ref<string>>;
  readAt: Readonly<Ref<number | null>>;
  reread(): Promise<void>;
  settled(): Promise<void>;
  holdWhile<R>(write: (key: K) => Promise<R>): Promise<WriteOutcome<R>>;
  adopt(key: K, change: (data: T) => T): void;
}

export function useServerRead<K, T>(
  key: () => K | null,
  fetcher: (key: K) => Promise<T>,
  options: ServerReadOptions<T, K>,
): ServerRead<K, T> {
  const state = shallowRef<ReadState<K, T>>({
    key: null,
    phase: 'empty',
    data: null,
    sentence: '',
    readAt: null,
    asked: 0,
    holding: 0,
  });
  let gone = false;
  let opening = 0;
  const out = new Map<number, Promise<void>>();

  function step(event: ReadEvent<K, T>): boolean {
    const before = state.value;
    const after = readStep(before, event);
    if (after === before) return false;
    state.value = after;
    const reading = after.phase === 'loading' || after.phase === 'refreshing';
    if (after.asked > before.asked && reading && after.key !== null) send(after.asked, after.key);
    return true;
  }

  function send(asked: number, forKey: K): void {
    let request: Promise<T>;
    try {
      request = fetcher(forKey);
    } catch (error: unknown) {
      request = Promise.reject(error);
    }
    const handled = request.then(
      (data) => {
        if (gone) return;
        if (step({ kind: 'answer', asked, data, at: Date.now() })) options.landed?.(data, forKey);
      },
      (error: unknown) => {
        if (gone) return;
        const missing = options.missing?.(error) ?? false;
        const sentence =
          state.value.phase === 'refreshing'
            ? (options.refreshFailure ?? getApiErrorMessage(error, options.failure))
            : getApiErrorMessage(error, options.failure);
        if (step({ kind: 'failure', asked, sentence, missing }) && missing) options.gone?.(forKey);
      },
    );
    const settledOne = handled.finally(() => out.delete(asked));
    out.set(asked, settledOne);
  }

  watch(
    key,
    (next) => {
      if (gone) return;
      if (step({ kind: 'key', key: next, lazy: options.lazy ?? false })) opening += 1;
    },
    { flush: 'sync', immediate: true },
  );

  if (getCurrentScope()) {
    onScopeDispose(() => {
      gone = true;
      state.value = { ...state.value, asked: state.value.asked + 1 };
    });
  }

  function reread(): Promise<void> {
    if (gone || !step({ kind: 'ask' })) return Promise.resolve();
    return out.get(state.value.asked) ?? Promise.resolve();
  }

  function settled(): Promise<void> {
    return out.get(state.value.asked) ?? Promise.resolve();
  }

  async function holdWhile<R>(write: (key: K) => Promise<R>): Promise<WriteOutcome<R>> {
    const madeOn = state.value.key;
    if (gone || madeOn === null) return { kind: 'left' };
    const mine = opening;
    step({ kind: 'hold' });
    let outcome: WriteOutcome<R>;
    try {
      outcome = { kind: 'ok', answer: await write(madeOn) };
    } catch (error: unknown) {
      outcome = { kind: 'failed', error };
    }
    if (gone || mine !== opening) return { kind: 'left' };
    step({ kind: 'release', key: madeOn });
    return outcome;
  }

  function adopt(forKey: K, change: (data: T) => T): void {
    if (!gone) step({ kind: 'adopt', key: forKey, change });
  }

  return {
    key: computed(() => state.value.key),
    phase: computed(() => state.value.phase),
    data: computed(() => state.value.data),
    sentence: computed(() => state.value.sentence),
    readAt: computed(() => state.value.readAt),
    reread,
    settled,
    holdWhile,
    adopt,
  };
}
