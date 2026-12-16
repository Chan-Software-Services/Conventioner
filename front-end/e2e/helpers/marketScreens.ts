import type { Page } from '@playwright/test';

/**
 * Where a market's screens live (E21/F02/S02).
 *
 * Every market screen is addressed by id, and takes its market from the server. A spec used to
 * write a market into `localStorage` and go to `/market-setup`, which carried no id; it names the
 * market in the URL now, the way a bookmark or a shared link would.
 */
export function marketSetupPath(marketId: string, page: string = 'setup'): string {
  // Every market page has its own address since E22/F04/S02.
  return `/markets/${encodeURIComponent(marketId)}/${page}`;
}

/**
 * A market's own address, `/<slug>`: its market page, for anyone (T469). The specs' twin of
 * `marketPagePath` in `src/utils/market.ts`, since the E2E helpers import nothing from `src/`.
 */
export function marketPagePath(slug: string): string {
  return `/${encodeURIComponent(slug)}`;
}

/** A market's vendor page, `/<slug>/vendor` (T469): the twin of `src/utils/market.ts`'s. */
export function vendorPagePath(slug: string): string {
  return `${marketPagePath(slug)}/vendor`;
}

/** Open one of a market's pages, the plan when none is named. */
export async function openMarketSetup(page: Page, marketId: string, tab?: string): Promise<void> {
  await page.goto(marketSetupPath(marketId, tab));
}

/** Matches the URL of any market's setup screen, for `waitForURL` after a redirect lands there. */
export const MARKET_SETUP_URL = /\/markets\/[^/]+\/setup(\?.*)?$/;

/** Any of a market's screens by id: every page on its bar (E22/F04/S02), and the flows. */
export function marketScreenPath(
  marketId: string,
  screen:
    | 'setup'
    | 'form'
    | 'applications'
    | 'settings'
    | 'assignments'
    | 'vendors'
    | 'payments'
    | 'requests'
    | 'attendance'
    | 'tools'
    | 'stats'
    | 'import'
    | 'layout',
): string {
  return `/markets/${encodeURIComponent(marketId)}/${screen}`;
}

/**
 * The review's One by one view (E38/F05/S01): the Applications tab opens on All, so a spec that
 * walks the queue asks for this one by its address, as a bookmark would.
 */
export function oneByOnePath(marketId: string): string {
  return `${marketScreenPath(marketId, 'applications')}?view=one`;
}
