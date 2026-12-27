import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';

export function loadedRoute(router: Router, path: string): RouteLocationNormalizedLoaded {
  const { name, ...route } = router.resolve(path);
  if (name === null) throw new Error(`No route is named for ${path}`);
  return { ...route, name };
}
