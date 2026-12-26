import { computed, onMounted, onUnmounted, shallowReadonly, shallowRef } from 'vue';
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRouter,
  type RouteLocationNormalized,
} from 'vue-router';

export type Move = (to: RouteLocationNormalized, from: RouteLocationNormalized) => boolean;

export interface NotSavedWork {
  id: string;
  name: string;
}

interface AsksItsOwnQuestion {
  ask: () => Promise<boolean | (() => void)>;
  notSaved?: () => NotSavedWork[];
}

export type UnsavedWorkOptions =
  | ({
      unsaved: () => boolean;
      inApp?: true;
      leaves?: Move;
    } & ({ sentence: string } | AsksItsOwnQuestion))
  | { unsaved: () => boolean; inApp: false };

export interface LeaveQuestion {
  title: string;
  sentence: string;
  dropLabel: string;
  words?: string;
  save?: () => Promise<void>;
}

interface OpenQuestion {
  readonly sentence: string;
  readonly custom: LeaveQuestion | null;
  answer: (leave: boolean) => void;
}

const question = shallowRef<OpenQuestion | null>(null);

export const leaveQuestion = shallowReadonly(question);

export function askToLeave(asking: string | LeaveQuestion): Promise<boolean> {
  question.value?.answer(false);
  const custom = typeof asking === 'string' ? null : asking;
  return new Promise<boolean>((resolve) => {
    const asked: OpenQuestion = {
      get sentence() {
        return typeof asking === 'string' ? asking : asking.sentence;
      },
      custom,
      answer: (leave) => {
        if (question.value === asked) question.value = null;
        resolve(leave);
      },
    };
    question.value = asked;
  });
}

export function answerLeaveQuestion(leave: boolean): void {
  question.value?.answer(leave);
}

type ScreenWithItsOwnQuestion = AsksItsOwnQuestion & { unsaved: () => boolean };

const screensThatCanSave = new Set<ScreenWithItsOwnQuestion>();

export async function mayEndTheSession(): Promise<boolean> {
  for (const screen of [...screensThatCanSave]) {
    if (screen.unsaved() && !(await screen.ask())) return false;
  }
  return true;
}

const lost = shallowRef<ReadonlyMap<string, string>>(new Map());

export const namesNotSaved = computed(() => [...lost.value.values()]);

export function keepTheNamesNotSaved(): void {
  const kept = new Map(lost.value);
  for (const screen of screensThatCanSave) {
    if (!screen.unsaved()) continue;
    for (const { id, name } of screen.notSaved?.() ?? []) {
      if (!kept.has(id)) kept.set(id, name);
    }
  }
  lost.value = kept;
}

export function forgetTheNamesNotSaved(): void {
  lost.value = new Map();
}

export function useUnsavedWork(options: UnsavedWorkOptions) {
  const { unsaved } = options;
  let gone = false;
  let lastAsked: OpenQuestion | null = null;

  function askFromThisScreen(asking: string | LeaveQuestion): Promise<boolean> {
    if (gone) return Promise.resolve(false);
    const answered = askToLeave(asking);
    lastAsked = question.value;
    return answered;
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = '';
  }
  const canSave = 'ask' in options ? options : null;
  onMounted(() => {
    window.addEventListener('beforeunload', onBeforeUnload);
    if (canSave) screensThatCanSave.add(canSave);
  });
  onUnmounted(() => {
    window.removeEventListener('beforeunload', onBeforeUnload);
    if (canSave) screensThatCanSave.delete(canSave);
    gone = true;
    if (question.value === lastAsked) lastAsked?.answer(false);
  });

  const screen = { askFromThisScreen };
  if (options.inApp === false) return screen;

  const router = useRouter();
  function onArrival(arrived: () => void): void {
    const stop = router.afterEach((_to, _from, failure) => {
      stop();
      if (!failure) arrived();
    });
  }

  const guard = async (to: RouteLocationNormalized, from: RouteLocationNormalized) => {
    const leaving = to.path !== from.path || !!options.leaves?.(to, from);
    if (to.name === 'login' || !leaving || !unsaved()) return true;
    if (!('ask' in options)) return askFromThisScreen(options.sentence);
    const agreed = await options.ask();
    if (typeof agreed === 'function') onArrival(agreed);
    return !!agreed;
  };
  onBeforeRouteLeave(guard);
  onBeforeRouteUpdate(guard);
  return screen;
}
