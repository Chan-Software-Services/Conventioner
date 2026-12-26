import { ref, type InjectionKey, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { OFFLINE_MESSAGE } from '@/utils/api';
import { safeNext } from '@/utils/signInNext';

export const PAGE_NOT_OPENED_MESSAGE = 'The page could not be opened. Try again to load it.';

export interface PageFailed {
  to: string;
  message: string;
}

export const PAGE_FAILED: InjectionKey<Ref<PageFailed | null>> = Symbol('pageFailed');

export function watchPageFailed(router: Router): Ref<PageFailed | null> {
  const failed = ref<PageFailed | null>(null);
  router.onError((_err, to) => {
    const message = navigator.onLine === false ? OFFLINE_MESSAGE : PAGE_NOT_OPENED_MESSAGE;
    failed.value = { to: to.fullPath, message };
  });
  router.afterEach((_to, _from, failure) => {
    if (!failure) failed.value = null;
  });
  return failed;
}

export function openAfresh(
  to: string,
  location: Pick<Location, 'assign' | 'reload'> = window.location,
): void {
  const path = safeNext(to);
  if (path) location.assign(path);
  else location.reload();
}
