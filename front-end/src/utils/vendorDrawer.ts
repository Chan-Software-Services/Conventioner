import { computed } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';
import { withoutQueryKey } from '@/utils/routeQuery';

export type VendorTab = 'application' | 'assignments' | 'payment' | 'history';

const TABS: readonly VendorTab[] = ['application', 'assignments', 'payment', 'history'];

const DRAWER_STEP = 'vendorDrawer';

function sameQuery(a: LocationQuery, b: LocationQuery): boolean {
  const values = (value: LocationQuery[string] | undefined) =>
    JSON.stringify(Array.isArray(value) ? value : [value]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => key in a && key in b && values(a[key]) === values(b[key]));
}

export function vendorIn(query: LocationQuery): string | null {
  const asked = String(query.vendor ?? '')
    .trim()
    .toLowerCase();
  return asked || null;
}

export function useVendorDrawer() {
  const route = useRoute();
  const router = useRouter();

  const email = computed(() => vendorIn(route.query));
  const tab = computed<VendorTab>(() => {
    const asked = String(route.query.vendorTab ?? '') as VendorTab;
    return TABS.includes(asked) ? asked : 'application';
  });

  function open(vendor: string, onTab: VendorTab = 'application') {
    const query: LocationQuery = { ...route.query, vendor: vendor.trim().toLowerCase() };
    if (onTab === 'application') delete query.vendorTab;
    else query.vendorTab = onTab;
    if (email.value) void router.replace({ query });
    else void router.push({ query, state: { [DRAWER_STEP]: true } });
  }

  function setTab(onTab: VendorTab) {
    if (email.value) open(email.value, onTab);
  }

  let goingBack = false;

  function close() {
    if (goingBack) return;
    const query = withoutQueryKey(withoutQueryKey(route.query, 'vendor'), 'vendorTab');
    const here = router.options.history.state;
    if (here[DRAWER_STEP] === true && isThisPage(here.back, query)) {
      goingBack = true;
      const landed = router.afterEach(() => {
        goingBack = false;
        landed();
      });
      router.back();
      return;
    }
    void router.replace({ query, state: { [DRAWER_STEP]: false } });
  }

  function isThisPage(address: unknown, query: LocationQuery): boolean {
    if (typeof address !== 'string') return false;
    const before = router.resolve(address);
    return before.path === route.path && sameQuery(before.query, query);
  }

  return { email, tab, open, setTab, close };
}
