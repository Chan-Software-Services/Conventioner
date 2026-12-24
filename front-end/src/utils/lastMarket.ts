const LAST_MARKET_KEY = 'lastMarketId';

export function lastMarketId(): string | null {
  try {
    return localStorage.getItem(LAST_MARKET_KEY);
  } catch {
    return null;
  }
}

export function rememberLastMarket(id: string): void {
  try {
    localStorage.setItem(LAST_MARKET_KEY, id);
  } catch {}
}

export function forgetLastMarket(): void {
  try {
    localStorage.removeItem(LAST_MARKET_KEY);
  } catch {}
}
