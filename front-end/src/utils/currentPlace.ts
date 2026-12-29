import { shallowRef } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    vendorFacing?: true;
  }
}

export type AppPlace = 'markets' | 'organizations' | 'approvals';

export function currentPlace(
  route: Pick<RouteLocationNormalizedLoaded, 'name' | 'params'>,
): AppPlace | null {
  if (route.name === 'markets' || route.params.marketId) return 'markets';
  if (route.name === 'organizations') return 'organizations';
  if (route.name === 'approvals') return 'approvals';
  return null;
}

export function isVendorFacing(route: Pick<RouteLocationNormalizedLoaded, 'matched'>): boolean {
  return route.matched.some((record) => record.meta.vendorFacing === true);
}

const absentVendorPage = shallowRef<string | null>(null);

export function vendorPageAnswered(slug: string, absent: boolean): void {
  if (absent) absentVendorPage.value = slug;
  else if (absentVendorPage.value === slug) absentVendorPage.value = null;
}

export function standsApart(
  route: Pick<RouteLocationNormalizedLoaded, 'matched' | 'params'>,
): boolean {
  return isVendorFacing(route) && route.params.marketSlug !== absentVendorPage.value;
}

export interface ShownLogo {
  organizationName: string;
  version: string;
}

export interface ShownMarket {
  marketId: string;
  name: string | null;
  logo: ShownLogo | null;
}

const shownMarkets = shallowRef<readonly { frame: symbol; market: ShownMarket }[]>([]);

export function marketShown(frame: symbol, market: ShownMarket | null): void {
  const others = shownMarkets.value.filter((told) => told.frame !== frame);
  shownMarkets.value = market ? [...others, { frame, market }] : others;
}

export function shownMarketFor(
  route: Pick<RouteLocationNormalizedLoaded, 'params'>,
): ShownMarket | null {
  const told = shownMarkets.value.filter(({ market }) => market.marketId === route.params.marketId);
  return told.at(-1)?.market ?? null;
}

export interface VendorLink {
  slug: string;
  signedIn: boolean;
}

const foundMarketPage = shallowRef<VendorLink | null>(null);

export function marketPageAnswered(slug: string, found: boolean, signedIn = false): void {
  if (found) foundMarketPage.value = { slug, signedIn };
  else if (foundMarketPage.value?.slug === slug) foundMarketPage.value = null;
}

export function vendorLinkFor(
  route: Pick<RouteLocationNormalizedLoaded, 'name' | 'matched' | 'params'>,
): VendorLink | null {
  const found = foundMarketPage.value;
  const slug = route.params.marketSlug;
  if (route.name !== 'market-page' || typeof slug !== 'string' || found?.slug !== slug) return null;
  return standsApart(route) ? found : null;
}
