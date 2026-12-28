import type { Page } from '@playwright/test';

export function marketSetupPath(marketId: string, page: string = 'setup'): string {
  return `/markets/${encodeURIComponent(marketId)}/${page}`;
}

export function marketPagePath(slug: string): string {
  return `/${encodeURIComponent(slug)}`;
}

export function vendorPagePath(slug: string): string {
  return `${marketPagePath(slug)}/vendor`;
}

export async function openMarketSetup(page: Page, marketId: string, tab?: string): Promise<void> {
  await page.goto(marketSetupPath(marketId, tab));
}

export const MARKET_SETUP_URL = /\/markets\/[^/]+\/setup(\?.*)?$/;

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
    | 'attendance'
    | 'tools'
    | 'stats'
    | 'import'
    | 'layout',
): string {
  return `/markets/${encodeURIComponent(marketId)}/${screen}`;
}

export function oneByOnePath(marketId: string): string {
  return `${marketScreenPath(marketId, 'applications')}?view=one`;
}
