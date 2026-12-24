import type { Router } from 'vue-router';

const settledByRouter = new WeakMap<Router, Promise<void>>();

export function routerSettled(router: Router): Promise<void> {
  let settled = settledByRouter.get(router);
  if (!settled) {
    settled = router.isReady().catch((err: unknown) => {
      console.error('The first navigation failed; carrying on without it.', err);
    });
    settledByRouter.set(router, settled);
  }
  return settled;
}
