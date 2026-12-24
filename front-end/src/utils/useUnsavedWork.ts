import { onMounted, onUnmounted, shallowReadonly, shallowRef } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized } from 'vue-router';

export type UnsavedWorkOptions =
  | {
      unsaved: () => boolean;
      sentence: string;
      inApp?: true;
    }
  | { unsaved: () => boolean; inApp: false };

interface LeaveQuestion {
  sentence: string;
  answer: (leave: boolean) => void;
}

const question = shallowRef<LeaveQuestion | null>(null);

export const leaveQuestion = shallowReadonly(question);

export function askToLeave(sentence: string): Promise<boolean> {
  question.value?.answer(false);
  return new Promise<boolean>((resolve) => {
    const asked: LeaveQuestion = {
      sentence,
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

function leavesTheWork(to: RouteLocationNormalized, from: RouteLocationNormalized): boolean {
  return to.path !== from.path && to.name !== 'login';
}

export function useUnsavedWork(options: UnsavedWorkOptions): void {
  const { unsaved } = options;

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = '';
  }
  onMounted(() => window.addEventListener('beforeunload', onBeforeUnload));
  onUnmounted(() => window.removeEventListener('beforeunload', onBeforeUnload));

  if (options.inApp === false) return;
  const { sentence } = options;
  const guard = async (to: RouteLocationNormalized, from: RouteLocationNormalized) => {
    if (!leavesTheWork(to, from) || !unsaved()) return true;
    return askToLeave(sentence);
  };
  onBeforeRouteLeave(guard);
  onBeforeRouteUpdate(guard);
}
