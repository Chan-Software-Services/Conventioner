// @vitest-environment happy-dom
/**
 * Only an approved organization creates markets (T832): once their organizations are read, the
 * Markets list draws "New market" only for someone with an approved organization, and says why
 * when they have none, in place of the
 * paragraph that would send them to create an organization first. The create-market dialog offers
 * only approved organizations.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';

import MarketsView from '@/views/MarketsView.vue';
import ElementOrgSelect from '@/components/elements/ElementOrgSelect.vue';
import { parseOrgFromApi } from '@/utils/organizations';

vi.mock('vue-router', async () => ({
  // ElementOrgSelect imports RouterLink itself, so the mock hands it the stub.
  RouterLink: (await import('@vue/test-utils')).RouterLinkStub,
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const fetchMarkets = vi.fn();
vi.mock('@/utils/market', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/market')>()),
  fetchMarkets: () => fetchMarkets(),
}));

const fetchOrganizations = vi.fn();
vi.mock('@/utils/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/organizations')>()),
  fetchOrganizations: () => fetchOrganizations(),
}));

vi.mock('@/utils/invitations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/invitations')>()),
  fetchInvitations: () => Promise.resolve([]),
}));

const ONLY_APPROVED = 'Only approved organizations create markets.';
const NEW_MARKET = '[data-testid="markets-create-button"]';
const NOTE = '[data-testid="markets-only-approved"]';
const NO_MARKET_YET = '[data-testid="markets-no-market-yet"]';

function organization(id: string, approved: boolean) {
  return parseOrgFromApi({
    id,
    name: `Organization ${id}`,
    approved,
    marketCount: 0,
    marketsWithOwnRole: {},
  });
}

const A_MARKET = {
  id: 'market-1',
  name: 'Riverside Spring Market',
  phase: 'draft',
  creationDate: '2026-04-01T00:00:00Z',
};

async function mountMarkets() {
  const wrapper = mount(MarketsView, {
    global: {
      stubs: { NewMarketOverlay: true, ManageMarketOverlay: true, RouterLink: RouterLinkStub },
    },
  });
  await flushPromises();
  return wrapper;
}

describe('the organizations read carries the approval', () => {
  it('reads approved from the server, and anything but true as not approved', () => {
    expect(organization('a', true).approved).toBe(true);
    expect(organization('a', false).approved).toBe(false);
    const older = parseOrgFromApi({ id: 'a', name: 'A', marketCount: 0, marketsWithOwnRole: {} });
    expect(older.approved).toBe(false);
  });
});

describe('Markets, for someone with no approved organization', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMarkets.mockReset();
    fetchOrganizations.mockReset();
    fetchMarkets.mockResolvedValue([]);
  });

  it('draws no New market, and says only approved organizations create markets', async () => {
    fetchOrganizations.mockResolvedValue([organization('a', false)]);
    const wrapper = await mountMarkets();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(false);
    expect(wrapper.find(NOTE).text()).toBe(ONLY_APPROVED);
  });

  it('says nothing after it: not the paragraph that sends them to create an organization', async () => {
    fetchOrganizations.mockResolvedValue([organization('a', false)]);
    const wrapper = await mountMarkets();
    expect(wrapper.find(NO_MARKET_YET).exists()).toBe(false);
    expect(wrapper.text()).not.toContain('You have not set up a market yet');
    expect(wrapper.text()).not.toContain('No markets found');
  });

  it('says it to someone with no organization at all', async () => {
    fetchOrganizations.mockResolvedValue([]);
    const wrapper = await mountMarkets();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(false);
    expect(wrapper.find(NOTE).text()).toBe(ONLY_APPROVED);
  });

  it('says it above the markets they already have, which are still listed', async () => {
    fetchMarkets.mockResolvedValue([A_MARKET]);
    fetchOrganizations.mockResolvedValue([organization('a', false)]);
    const wrapper = await mountMarkets();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(false);
    expect(wrapper.find(NOTE).text()).toBe(ONLY_APPROVED);
    expect(wrapper.text()).toContain('Riverside Spring Market');
  });
});

describe('Markets, for someone with an approved organization', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMarkets.mockReset();
    fetchOrganizations.mockReset();
    fetchMarkets.mockResolvedValue([]);
  });

  it('is as it is today: New market, no note, the first-time paragraph', async () => {
    fetchOrganizations.mockResolvedValue([organization('a', false), organization('b', true)]);
    const wrapper = await mountMarkets();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(true);
    expect(wrapper.find(NOTE).exists()).toBe(false);
    expect(wrapper.find(NO_MARKET_YET).exists()).toBe(true);
  });
});

describe('Markets, while the organizations cannot be judged', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMarkets.mockReset();
    fetchOrganizations.mockReset();
    fetchMarkets.mockResolvedValue([]);
  });

  it('draws New market while the organizations read is out', async () => {
    fetchOrganizations.mockReturnValue(new Promise(() => {}));
    const wrapper = mount(MarketsView, {
      global: {
        stubs: { NewMarketOverlay: true, ManageMarketOverlay: true, RouterLink: RouterLinkStub },
      },
    });
    await flushPromises();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(true);
    expect(wrapper.find(NOTE).exists()).toBe(false);
  });

  it('draws New market when the organizations read failed: the server says the same sentence', async () => {
    fetchOrganizations.mockRejectedValue(new Error('down'));
    const wrapper = await mountMarkets();
    expect(wrapper.find(NEW_MARKET).exists()).toBe(true);
    expect(wrapper.find(NOTE).exists()).toBe(false);
  });
});

describe('the create-market dialog’s organization select', () => {
  beforeEach(() => fetchOrganizations.mockReset());

  async function mountSelect() {
    const wrapper = mount(ElementOrgSelect, {
      props: { modelValue: '' },
      global: { stubs: { RouterLink: RouterLinkStub } },
    });
    await flushPromises();
    return wrapper;
  }

  it('lists only the approved organizations', async () => {
    fetchOrganizations.mockResolvedValue([
      organization('a', false),
      organization('b', true),
      organization('c', true),
    ]);
    const wrapper = await mountSelect();
    const options = wrapper.findAll('option').map((option) => option.text());
    expect(options).toEqual(['Select organization', 'Organization b', 'Organization c']);
  });

  it('is plain text when exactly one is approved, and chooses it', async () => {
    fetchOrganizations.mockResolvedValue([organization('a', false), organization('b', true)]);
    const wrapper = await mountSelect();
    expect(wrapper.find('[data-testid="org-select-only"]').text()).toBe('Organization b');
    expect(wrapper.find('select').exists()).toBe(false);
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['b']);
  });

  it('says only approved organizations create markets when none of theirs is', async () => {
    fetchOrganizations.mockResolvedValue([organization('a', false)]);
    const wrapper = await mountSelect();
    expect(wrapper.find('[data-testid="org-select-empty-hint"]').text()).toBe(ONLY_APPROVED);
    expect(wrapper.text()).not.toContain('No organizations available');
    expect(wrapper.find('[data-testid="org-select-create-link"]').exists()).toBe(false);
    expect(wrapper.find('select').attributes('disabled')).toBeDefined();
  });

  it('still sends someone with no organization at all to create one', async () => {
    fetchOrganizations.mockResolvedValue([]);
    const wrapper = await mountSelect();
    expect(wrapper.find('[data-testid="org-select-empty-hint"]').text()).toContain(
      'No organizations available.',
    );
    expect(wrapper.find('[data-testid="org-select-create-link"]').exists()).toBe(true);
  });
});
