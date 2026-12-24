import { computed, getCurrentScope, onScopeDispose, shallowRef, watch } from 'vue';
import { getApiErrorMessage, SERVER_FAULT_MESSAGE } from '@/utils/api';

export type SubmitPhase =
  | { kind: 'editing' }
  | { kind: 'sending' }
  | { kind: 'refused'; sentence: string }
  | { kind: 'done' };

export interface SubmitState {
  phase: SubmitPhase;
  opening: number;
}

export type SubmitEvent =
  | { kind: 'submit' }
  | { kind: 'ok'; opening: number }
  | { kind: 'refused'; opening: number; sentence: string }
  | { kind: 'edit' }
  | { kind: 'open' };

const EDITING: SubmitPhase = { kind: 'editing' };

export function submitStep(state: SubmitState, event: SubmitEvent): SubmitState {
  const { phase } = state;
  switch (event.kind) {
    case 'open':
      return { phase: EDITING, opening: state.opening + 1 };
    case 'submit':
      return phase.kind === 'sending' ? state : { ...state, phase: { kind: 'sending' } };
    case 'edit':
      return phase.kind === 'refused' || phase.kind === 'done'
        ? { ...state, phase: EDITING }
        : state;
    case 'ok':
      return phase.kind === 'sending' && event.opening === state.opening
        ? { ...state, phase: { kind: 'done' } }
        : state;
    case 'refused':
      return phase.kind === 'sending' && event.opening === state.opening
        ? { ...state, phase: { kind: 'refused', sentence: event.sentence } }
        : state;
  }
}

export class Refusal extends Error {
  constructor(readonly sentence: string) {
    super(sentence);
  }
}

export function refusalSentence(error: unknown): string | undefined {
  return error instanceof Refusal ? error.sentence : undefined;
}

export type LateAnswer<T> = { ok: true; answer: T } | { ok: false; error: unknown };

export interface SubmitHandlers<T> {
  done?: (answer: T) => void | Promise<void>;
  refused?: (error: unknown) => string | void;
  late?: (answer: LateAnswer<T>) => void;
}

export interface SubmitOptions {
  scope?: () => unknown;
  failure?: string;
}

export function useSubmit(options: SubmitOptions = {}) {
  const failure = options.failure ?? SERVER_FAULT_MESSAGE;
  let now: SubmitState = { phase: EDITING, opening: 0 };
  const state = shallowRef<SubmitState>(now);
  let gone = false;

  function step(event: SubmitEvent) {
    now = submitStep(now, event);
    state.value = now;
  }

  if (options.scope) watch(options.scope, () => step({ kind: 'open' }), { flush: 'sync' });
  if (getCurrentScope()) {
    onScopeDispose(() => {
      gone = true;
      step({ kind: 'open' });
    });
  }

  const phase = computed(() => state.value.phase);
  const sending = computed(() => phase.value.kind === 'sending');
  const sentence = computed(() => (phase.value.kind === 'refused' ? phase.value.sentence : ''));

  async function submit<T>(
    send: (isCurrent: () => boolean) => Promise<T>,
    handlers: SubmitHandlers<T> = {},
  ) {
    const before = now;
    step({ kind: 'submit' });
    if (now === before) return;
    const opening = now.opening;
    const isCurrent = () => !gone && now.opening === opening;
    let answer: T;
    try {
      answer = await send(isCurrent);
    } catch (error: unknown) {
      if (gone) return;
      if (now.opening !== opening) {
        handlers.late?.({ ok: false, error });
        return;
      }
      const said = handlers.refused?.(error);
      step({
        kind: 'refused',
        opening,
        sentence:
          typeof said === 'string'
            ? said
            : (refusalSentence(error) ?? getApiErrorMessage(error, failure)),
      });
      return;
    }
    if (gone) return;
    if (now.opening !== opening) {
      handlers.late?.({ ok: true, answer });
      return;
    }
    step({ kind: 'ok', opening });
    await handlers.done?.(answer);
  }

  function edit() {
    step({ kind: 'edit' });
  }

  return { phase, sending, sentence, submit, edit };
}

export type Submission = ReturnType<typeof useSubmit>;
