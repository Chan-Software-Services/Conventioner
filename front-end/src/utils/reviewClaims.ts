import { getCurrentInstance, onUnmounted, ref, type Ref } from 'vue';
import { api } from '@/utils/api';
import type { Application } from '@/assets/types/datatypes';

export const CLAIM_RENEWAL_MS = 60_000;
export const IDLE_AFTER_MS = 5 * 60_000;

export function useReviewClaims(marketId: Ref<string>, { onDealt }: { onDealt?: () => void } = {}) {
  const held = ref<string | null>(null);
  let renewal: ReturnType<typeof setInterval> | null = null;
  let lastActive = Date.now();
  let asked = 0;
  let left = 0;
  let answered = 0;
  const overtaken = new Set<string>();

  function touch() {
    lastActive = Date.now();
  }

  function stopRenewing() {
    if (renewal !== null) clearInterval(renewal);
    renewal = null;
  }

  async function renew() {
    const id = held.value;
    if (!id || !marketId.value) return;
    if (Date.now() - lastActive >= IDLE_AFTER_MS) {
      stopRenewing();
      return;
    }
    try {
      const { data } = await api.put(`/markets/${marketId.value}/applications/${id}/claim`);
      if (!data?.held && held.value === id) held.value = null;
    } catch {}
  }

  async function next(
    after: string | null,
    includeFollowUps: boolean,
    want: string | null = null,
    mineOnly = false,
  ): Promise<Application | null | undefined> {
    touch();
    const mine = ++asked;
    let data;
    try {
      ({ data } = await api.post(`/markets/${marketId.value}/review/next`, {
        after,
        includeFollowUps,
        ...(want ? { want } : {}),
        ...(mineOnly ? { mineOnly } : {}),
      }));
    } catch (err) {
      if (mine !== asked) return undefined;
      settle(mine);
      throw err;
    }
    const app = (data?.application ?? null) as Application | null;
    if (typeof data?.dealt === 'number' && data.dealt > 0) onDealt?.();
    if (mine !== asked) {
      if (app) {
        if (left === asked || (answered === asked && app.id !== held.value)) letGo(app.id);
        else if (answered !== asked) overtaken.add(app.id);
      }
      return undefined;
    }
    held.value = app?.id ?? null;
    stopRenewing();
    if (app) renewal = setInterval(() => void renew(), CLAIM_RENEWAL_MS);
    settle(mine);
    return app;
  }

  function settle(mine: number) {
    answered = mine;
    for (const id of overtaken) if (id !== held.value) letGo(id);
    overtaken.clear();
  }

  function release() {
    left = ++asked;
    for (const id of overtaken) letGo(id);
    overtaken.clear();
    const id = held.value;
    stopRenewing();
    held.value = null;
    if (id) letGo(id);
  }

  function letGo(id: string) {
    if (!marketId.value) return;
    void api.delete(`/markets/${marketId.value}/applications/${id}/claim`).catch(() => undefined);
  }

  if (getCurrentInstance()) onUnmounted(release);
  return { held, next, release, touch };
}
