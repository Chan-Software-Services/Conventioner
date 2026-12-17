// @vitest-environment happy-dom
/**
 * An organization that has used the day's TypeSafe checks (T832) gets a proposal made by the rules
 * alone, and the review step says so, with how long until the checks come back. A proposal TypeSafe
 * read, or one that asked nothing, says nothing of it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

import StartFromCsvView from '@/views/StartFromCsvView.vue';
import { IntakeMode, MarketPhase, type Market } from '@/assets/types/datatypes';
import { waitInWords, type Proposal } from '@/utils/csvProposal';
import { answersRefusing } from './support/servedAnswers';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: { marketId: 'market-1' } }),
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});
vi.mock('@/utils/openMarket', () => ({
  useOpenMarket: () => ({
    market: ref({
      id: 'market-1',
      name: 'Riverside',
      phase: MarketPhase.Draft,
      intakeMode: IntakeMode.Csv,
      actionRefusals: answersRefusing(),
      reviewTeam: { reviewers: [] },
    } as unknown as Market),
    status: ref('ready'),
    refresh: vi.fn(),
  }),
}));

const proposalWith = (typesafe: Proposal['typesafe']): Proposal => ({
  rowCount: 1,
  responses: 1,
  columns: [],
  plan: { dates: [], year: null, tiers: [], ceiling: null, disagreements: [], check: [] },
  notAsked: [],
  typesafe,
});

async function reviewOf(typesafe: Proposal['typesafe']) {
  api.get.mockReset().mockResolvedValue({ data: { configured: true } });
  api.post.mockReset().mockResolvedValue({ data: proposalWith(typesafe) });
  const wrapper = mount(StartFromCsvView, {
    global: { stubs: { MarketFrame: { template: '<div><slot /></div>' }, ProposalLedger: true } },
  });
  await flushPromises();
  const input = wrapper.get('[data-testid="start-from-csv-file-input"]');
  const file = new File(['Email Address\nada@example.test\n'], 'responses.csv');
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  await input.trigger('change');
  await flushPromises();
  return wrapper;
}

const USED = '[data-testid="start-from-csv-typesafe-used"]';

beforeEach(() => vi.clearAllMocks());

describe('the review step of a proposal made without TypeSafe for the day', () => {
  it('says the rules read the columns and when the checks come back', async () => {
    const wrapper = await reviewOf({ asked: false, dailyUsed: true, retryAfter: 3 * 3600 });

    expect(wrapper.get(USED).text()).toBe(
      "Your organization has used today's TypeSafe checks, so these columns were read by the " +
        'rules alone. They come back in 3 hours.',
    );
  });

  it('says nothing when TypeSafe read the columns', async () => {
    const wrapper = await reviewOf({ asked: true });

    expect(wrapper.find(USED).exists()).toBe(false);
  });

  it('says nothing when nothing was asked', async () => {
    const wrapper = await reviewOf({ asked: false });

    expect(wrapper.find(USED).exists()).toBe(false);
  });
});

describe('a wait in words', () => {
  it.each([
    [1, '1 minute'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [1500, '25 minutes'],
    [2 * 3600, '120 minutes'],
    [2 * 3600 + 1, '3 hours'],
    [10800, '3 hours'],
    [86399, '24 hours'],
  ])('%s seconds is %s', (seconds, words) => {
    expect(waitInWords(seconds)).toBe(words);
  });
});
