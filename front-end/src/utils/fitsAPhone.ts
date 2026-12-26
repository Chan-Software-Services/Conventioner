import type { RouteLocationNormalizedLoaded } from 'vue-router';
import type { SetupViewPage } from '@/utils/marketPage';

declare module 'vue-router' {
  interface RouteMeta {
    fitsAPhone?: true | readonly SetupViewPage[];
  }
}

export function fitsAPhone(route: RouteLocationNormalizedLoaded): boolean {
  const page = route.params.page;
  return route.matched.some((r) => {
    const fits = r.meta.fitsAPhone;
    return (
      fits === true ||
      (Array.isArray(fits) && typeof page === 'string' && fits.includes(page as SetupViewPage))
    );
  });
}
