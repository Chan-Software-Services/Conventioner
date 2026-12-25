import type { Router } from 'vue-router';
import { useMarketStore } from '@/stores/market';
import { api, getApiErrorStatus, onSessionEnded } from '@/utils/api';
import { loginAddress } from '@/utils/signInNext';
import { siteAdmin } from '@/utils/siteAdmin';
import { keepTheNamesNotSaved } from '@/utils/useUnsavedWork';

export function forgetTheSession(): void {
  localStorage.clear();
  siteAdmin.value = false;
  useMarketStore().clear();
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
}

export function endSession(router: Router, { ended }: { ended: boolean }): void {
  const here = router.currentRoute.value;
  if (ended) keepTheNamesNotSaved();
  forgetTheSession();
  void router.push(loginAddress(here.fullPath, { ended }));
}

export async function endTheSessionOnTheServer(): Promise<void> {
  try {
    await fetch(`${import.meta.env.VITE_FLASK_HOST}/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch (error) {
    console.error('Logout failed:', error);
  }
}

export async function signOut(router: Router): Promise<void> {
  await endTheSessionOnTheServer();
  forgetTheSession();
  await router.push('/login');
}

export type SignedOutEverywhere = 'done' | 'ended' | 'failed';

export async function signOutEverywhere(router: Router): Promise<SignedOutEverywhere> {
  try {
    await api.post('/logout-everywhere');
  } catch (error) {
    return getApiErrorStatus(error) === 401 ? 'ended' : 'failed';
  }
  forgetTheSession();
  await router.push(loginAddress(null, { everywhere: true }));
  return 'done';
}

export function keepsTheSession(router: Router, err: unknown): boolean {
  const status = getApiErrorStatus(err);
  if (status === null || status >= 500) return true;
  endSession(router, { ended: status === 401 });
  return false;
}

export function installSessionEnded(router: Router): () => void {
  return onSessionEnded(() => {
    const here = router.currentRoute.value;
    if (here.matched.some((record) => record.meta.public === true)) return;
    endSession(router, { ended: true });
  });
}
