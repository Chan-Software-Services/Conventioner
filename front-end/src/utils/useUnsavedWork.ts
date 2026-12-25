import { onMounted, onUnmounted, shallowReadonly, shallowRef } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized } from 'vue-router';

export type Move = (to: RouteLocationNormalized, from: RouteLocationNormalized) => boolean;

export type UnsavedWorkOptions =
  | ({
      unsaved: () => boolean;
      inApp?: true;
      leaves?: Move;
    } & ({ sentence: string } | { ask: () => Promise<boolean> }))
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
  onMounted(() => window.addEventListener('beforeunload', onBeforeUnload));
  onUnmounted(() => {
    window.removeEventListener('beforeunload', onBeforeUnload);
    gone = true;
    if (question.value === lastAsked) lastAsked?.answer(false);
  });

  const screen = { askFromThisScreen };
  if (options.inApp === false) return screen;

  const guard = async (to: RouteLocationNormalized, from: RouteLocationNormalized) => {
    const leaving = to.path !== from.path || !!options.leaves?.(to, from);
    if (to.name === 'login' || !leaving || !unsaved()) return true;
    return 'ask' in options ? options.ask() : askFromThisScreen(options.sentence);
  };
  onBeforeRouteLeave(guard);
  onBeforeRouteUpdate(guard);
  return screen;
}
