import type { HistoryState, Router } from 'vue-router';

const DRAFTED_FROM = 'draftedFrom';

export function draftedFromState(fileName: string): HistoryState {
  return { [DRAFTED_FROM]: fileName };
}

export function takeDraftedFrom(router: Router, fullPath: string): string | null {
  const name = router.options.history.state[DRAFTED_FROM];
  if (typeof name !== 'string' || !name) return null;
  router.options.history.replace(fullPath, { [DRAFTED_FROM]: null });
  return name;
}
