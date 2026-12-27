import { vi, type Mock } from 'vitest';
import { answersRefusing } from './servedAnswers';

export const MARKET_ID = 'market-1';

export function marketRoute(page: string = 'setup') {
  return { name: 'market-setup', params: { marketId: MARKET_ID, page }, query: {}, matched: [] };
}

export function marketRouter() {
  return {
    push: vi.fn(),
    replace: vi.fn(),
    options: { history: { state: {}, replace: vi.fn() } },
  };
}

export function serveMarket(
  get: Mock,
  market: Record<string, unknown>,
  otherwise: (url: string) => unknown = () => Promise.resolve({ data: {} }),
): void {
  const served = { actionRefusals: answersRefusing(), ...market };
  get.mockImplementation((url: string) =>
    url === `/markets/${market.id}`
      ? Promise.resolve({ data: { market: served } })
      : otherwise(url),
  );
}
