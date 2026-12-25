import { computed, getCurrentInstance, onMounted, onUnmounted, readonly, shallowRef } from 'vue';
import { getApiErrorMessage, getApiErrorStatus } from '@/utils/api';

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'refused';

const TAKEN_BACK = ' The plan is back as it was last saved.';

export function isRefusal(err: unknown): boolean {
  const status = getApiErrorStatus(err);
  if (status === null || status < 400 || status > 499) return false;
  return status !== 401 && status !== 408 && status !== 429;
}

export interface AutosaveOptions {
  send: () => Promise<void>;
  sendOnUnload: () => boolean;
  afterSave: () => Promise<void> | void;
  afterRefusal: (sentence: string) => Promise<void> | void;
  may: () => boolean;
  failure: string;
  keepOnRefusal?: boolean;
  delay?: number;
  takesBackOnFailure?: boolean;
}

export type AutosavePhase =
  | { kind: 'clean'; saved: boolean }
  | { kind: 'pausing' }
  | { kind: 'held' }
  | { kind: 'sending'; after: 'none' | 'pausing' | 'wanted'; drop: boolean; forgotten: boolean }
  | { kind: 'failed'; sentence: string }
  | { kind: 'refused'; sentence: string; kept: boolean };

type SendingPhase = Extract<AutosavePhase, { kind: 'sending' }>;

export interface AutosaveState {
  phase: AutosavePhase;
  hold: boolean;
}

export type AutosaveEvent =
  | { kind: 'edit' }
  | { kind: 'pauseEnds' }
  | { kind: 'ok' }
  | { kind: 'failed'; sentence: string }
  | { kind: 'refused'; sentence: string; keep: boolean }
  | { kind: 'lost' }
  | { kind: 'holdOn' }
  | { kind: 'holdOff' }
  | { kind: 'flush' }
  | { kind: 'forget' }
  | { kind: 'savedEnds' };

export interface AutosaveStep {
  state: AutosaveState;
  send: boolean;
}

const CLEAN: AutosavePhase = { kind: 'clean', saved: false };
const SENDING: AutosavePhase = { kind: 'sending', after: 'none', drop: false, forgotten: false };

export function transition(state: AutosaveState, event: AutosaveEvent): AutosaveStep {
  const { phase, hold } = state;
  const same: AutosaveStep = { state, send: false };
  const to = (next: AutosavePhase, nextHold = hold, send = false): AutosaveStep => ({
    state: { phase: next, hold: nextHold },
    send,
  });
  const holdOn = () => (hold ? same : to(phase, true));
  const holdOff = () => (hold ? to(phase, false) : same);
  const waiting: AutosavePhase = hold ? { kind: 'held' } : { kind: 'pausing' };
  const sendWanted = () => (hold ? to({ kind: 'held' }) : to(SENDING, hold, true));
  const afterAForgottenCopy = (sent: SendingPhase) => {
    if (sent.drop || sent.after === 'none') return to(CLEAN);
    if (sent.after === 'pausing') return to({ kind: 'pausing' });
    return sendWanted();
  };
  switch (phase.kind) {
    case 'clean':
      if (event.kind === 'edit') return to(waiting);
      if (event.kind === 'holdOn') return holdOn();
      if (event.kind === 'holdOff') return holdOff();
      if (event.kind === 'savedEnds') return phase.saved ? to(CLEAN) : same;
      return same;
    case 'pausing':
      if (event.kind === 'edit') return to({ kind: 'pausing' });
      if (event.kind === 'pauseEnds' || event.kind === 'flush') return to(SENDING, hold, true);
      if (event.kind === 'lost' || event.kind === 'forget') return to(CLEAN);
      if (event.kind === 'holdOn') return to({ kind: 'held' }, true);
      return same;
    case 'held':
      if (event.kind === 'holdOff') return to({ kind: 'pausing' }, false);
      if (event.kind === 'flush') return to(SENDING, hold, true);
      if (event.kind === 'lost' || event.kind === 'forget') return to(CLEAN);
      return same;
    case 'sending':
      switch (event.kind) {
        case 'edit':
          if (phase.drop || phase.after === 'wanted') return same;
          return to({ ...phase, after: hold ? 'wanted' : 'pausing' });
        case 'pauseEnds':
        case 'flush':
          return phase.after === 'pausing' ? to({ ...phase, after: 'wanted' }) : same;
        case 'holdOn':
          if (hold) return same;
          return to({ ...phase, after: phase.after === 'pausing' ? 'wanted' : phase.after }, true);
        case 'holdOff':
          if (!hold) return same;
          return to({ ...phase, after: phase.after === 'wanted' ? 'pausing' : phase.after }, false);
        case 'lost':
          return phase.drop ? same : to({ ...phase, drop: true });
        case 'forget':
          if (phase.forgotten && phase.after === 'none') return same;
          return to({ ...phase, after: 'none', forgotten: true });
        case 'ok':
          if (phase.forgotten) return afterAForgottenCopy(phase);
          if (phase.drop) return to({ kind: 'clean', saved: phase.after === 'none' });
          if (phase.after === 'none') return to({ kind: 'clean', saved: true });
          if (phase.after === 'pausing') return to({ kind: 'pausing' });
          return sendWanted();
        case 'failed':
          if (phase.forgotten) return afterAForgottenCopy(phase);
          if (phase.drop) return to(CLEAN);
          if (phase.after === 'none') return to({ kind: 'failed', sentence: event.sentence });
          if (phase.after === 'pausing') return to({ kind: 'pausing' });
          return sendWanted();
        case 'refused':
          if (phase.forgotten) return afterAForgottenCopy(phase);
          return to({ kind: 'refused', sentence: event.sentence, kept: event.keep && !phase.drop });
        default:
          return same;
      }
    case 'failed':
      if (event.kind === 'edit') return to(waiting);
      if (event.kind === 'lost' || event.kind === 'forget') return to(CLEAN);
      if (event.kind === 'holdOn') return holdOn();
      if (event.kind === 'holdOff') return holdOff();
      if (event.kind === 'flush') return to(SENDING, hold, true);
      return same;
    case 'refused':
      if (event.kind === 'edit') return to(waiting);
      if (event.kind === 'lost') return phase.kept ? to({ ...phase, kept: false }) : same;
      if (event.kind === 'forget') return to(CLEAN);
      if (event.kind === 'holdOn') return holdOn();
      if (event.kind === 'holdOff') return holdOff();
      if (event.kind === 'flush') return phase.kept ? to(SENDING, hold, true) : same;
      return same;
  }
}

export function statusOf(phase: AutosavePhase): AutosaveStatus {
  switch (phase.kind) {
    case 'clean':
      return phase.saved ? 'saved' : 'idle';
    case 'sending':
      return 'saving';
    case 'failed':
      return 'failed';
    case 'refused':
      return 'refused';
    default:
      return 'idle';
  }
}

export function messageOf(phase: AutosavePhase, keepsOnRefusal = false): string {
  if (phase.kind === 'failed') return phase.sentence;
  if (phase.kind !== 'refused') return '';
  if (phase.kept || keepsOnRefusal) return phase.sentence;
  return (/[.!?…]$/.test(phase.sentence) ? phase.sentence : `${phase.sentence}.`) + TAKEN_BACK;
}

export function unsavedIn(phase: AutosavePhase): boolean {
  if (phase.kind === 'clean') return false;
  if (phase.kind === 'refused') return phase.kept;
  return true;
}

function behindIn(phase: AutosavePhase): boolean {
  if (phase.kind === 'sending') return phase.after !== 'none';
  return unsavedIn(phase);
}

function forgottenIn(phase: AutosavePhase): boolean {
  return phase.kind === 'sending' && phase.forgotten;
}

function pauseRuns(state: AutosaveState): boolean {
  return (
    state.phase.kind === 'pausing' ||
    (state.phase.kind === 'sending' && state.phase.after === 'pausing')
  );
}

export function useAutosave(options: AutosaveOptions) {
  const delay = options.delay ?? 600;
  const refusal = options.takesBackOnFailure ? () => true : isRefusal;
  const state = shallowRef<AutosaveState>({ phase: CLEAN, hold: false });
  let out: Promise<string | null> | null = null;
  let pause: ReturnType<typeof setTimeout> | null = null;
  let savedShown: ReturnType<typeof setTimeout> | null = null;

  function stopPause() {
    if (pause !== null) clearTimeout(pause);
    pause = null;
  }

  function pauseEnds() {
    pause = null;
    feed(options.may() ? { kind: 'pauseEnds' } : { kind: 'lost' });
  }

  function feed(event: AutosaveEvent) {
    const before = state.value;
    const step = transition(before, event);
    if (step.state === before) return;
    state.value = step.state;

    const runs = pauseRuns(step.state);
    if (!runs || event.kind === 'edit') stopPause();
    const wasSaved = before.phase.kind === 'clean' && before.phase.saved;
    const isSaved = step.state.phase.kind === 'clean' && step.state.phase.saved;
    if (!isSaved && savedShown !== null) {
      clearTimeout(savedShown);
      savedShown = null;
    }
    if (isSaved && !wasSaved) {
      savedShown = setTimeout(() => {
        savedShown = null;
        feed({ kind: 'savedEnds' });
      }, 2000);
    }
    if (step.send) startSend();
    else if (runs && pause === null) {
      if (delay === 0) pauseEnds();
      else pause = setTimeout(pauseEnds, delay);
    }
  }

  function startSend() {
    const answered = options.send().then(
      async () => {
        out = null;
        if (!options.may()) feed({ kind: 'lost' });
        feed({ kind: 'ok' });
        await options.afterSave();
        return null;
      },
      async (err: unknown) => {
        out = null;
        const sentence = getApiErrorMessage(err, options.failure);
        if (!options.may()) feed({ kind: 'lost' });
        const refused = refusal(err);
        const forgotten = forgottenIn(state.value.phase);
        feed(
          refused
            ? { kind: 'refused', sentence, keep: Boolean(options.keepOnRefusal) }
            : { kind: 'failed', sentence },
        );
        if (forgotten) return null;
        if (refused) await options.afterRefusal(sentence);
        return sentence;
      },
    );
    out = answered;
  }

  function edited() {
    if (!options.may()) return;
    feed({ kind: 'edit' });
  }

  function hold(next: boolean) {
    feed({ kind: next ? 'holdOn' : 'holdOff' });
  }

  async function flush(): Promise<string | null> {
    if (!options.may()) {
      feed({ kind: 'lost' });
      return null;
    }
    feed({ kind: 'flush' });
    for (;;) {
      if (out) {
        const stopped = await out;
        if (stopped !== null) return stopped;
        continue;
      }
      if (!unsavedIn(state.value.phase)) return null;
      if (!options.may()) {
        feed({ kind: 'lost' });
        return null;
      }
      const before = state.value;
      feed({ kind: 'flush' });
      if (state.value === before) return null;
    }
  }

  function retry() {
    void flush();
  }

  function forgetUnsendable() {
    if (!options.may()) feed({ kind: 'lost' });
  }

  function forget() {
    feed({ kind: 'forget' });
  }

  function onPageHide() {
    if (!options.may()) return;
    if (behindIn(state.value.phase)) options.sendOnUnload();
  }

  if (getCurrentInstance()) {
    onMounted(() => window.addEventListener('pagehide', onPageHide));
    onUnmounted(() => {
      window.removeEventListener('pagehide', onPageHide);
      void flush();
    });
  }

  return {
    status: readonly(computed(() => statusOf(state.value.phase))),
    message: readonly(computed(() => messageOf(state.value.phase, Boolean(options.keepOnRefusal)))),
    unsaved: computed(() => unsavedIn(state.value.phase)),
    edited,
    hold,
    flush,
    retry,
    forgetUnsendable,
    forget,
  };
}
