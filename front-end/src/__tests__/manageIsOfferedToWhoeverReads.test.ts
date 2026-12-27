import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import MarketSummaryCard from '@/components/MarketSummaryCard.vue';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import { MarketAction } from '@/utils/marketActions';
import { answersRefusing, VIEWER_ANSWERS } from './support/servedAnswers';

function card(actionRefusals: Record<string, string | null> | undefined) {
  const market = {
    id: 'market-1',
    name: 'Night Market',
    phase: MarketPhase.Applications,
    setupObject: { marketDates: [] },
    actionRefusals,
  } as unknown as Market;
  return mount(MarketSummaryCard, { props: { market } });
}

const manage = (wrapper: ReturnType<typeof card>) =>
  wrapper.find('[data-testid="market-card-manage-button"]');

describe("a market's card", () => {
  it('offers Manage to a Viewer, who may read the market', () => {
    expect(manage(card(VIEWER_ANSWERS)).exists()).toBe(true);
  });

  it('does not offer it to someone the market read refuses', () => {
    expect(manage(card(answersRefusing(...Object.values(MarketAction)))).exists()).toBe(false);
    expect(manage(card(undefined)).exists()).toBe(false);
  });
});
