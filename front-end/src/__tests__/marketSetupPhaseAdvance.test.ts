import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import PhaseRail from '@/components/PhaseRail.vue';
import ElementMarketDates from '@/components/elements/ElementMarketDates.vue';
import { marketRoute, marketRouter, serveMarket } from './support/marketScreen';
import { useMarketStore } from '@/stores/market';
import OpenApplicationsDialog from '@/components/market/OpenApplicationsDialog.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));

vi.mock('vue-router', () => ({
  useRouter: () => marketRouter(),
  useRoute: () => marketRoute(),
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const PLANNED_SETUP = {
  priority: [],
  marketDates: [{ date: '2026-08-01' }],
  tiers: [{ id: 0, name: 'Gold' }],
  locations: [{ name: 'Main Hall' }],
  sections: [{ name: 'Riverside', count: 2 }],
  assignmentOptions: { maxAssignmentsPerVendor: 2, maxHalfTableProportionPerSection: 100 },
};

const SERVER_MARKET_AFTER_TRANSITION = {
  id: 'market-1',
  name: 'Riverside Spring',
  phase: 'applications',
  isDraft: false,
  setupObject: {
    priority: [],
    marketDates: [{ date: '2026-08-01' }],
    tiers: [{ id: 0, name: 'Gold' }],
    locations: [{ name: 'Main Hall' }],
    sections: [{ name: 'Riverside', count: 2 }],
    assignmentOptions: {},
  },
};

const SAVED_DRAFT = {
  ...SERVER_MARKET_AFTER_TRANSITION,
  phase: 'draft',
  isDraft: true,
};

beforeEach(() => {
  setActivePinia(createPinia());
  api.get.mockReset();
  api.put.mockReset();
  api.post.mockReset();
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: {} });
  serveMarket(api.get, SAVED_DRAFT);
});

afterEach(() => {
  vi.useRealTimers();
});

async function mountThePlan(stubs: Record<string, boolean> = {}) {
  vi.useFakeTimers();
  const wrapper = mount(MarketSetupView, {
    shallow: true,
    global: {
      stubs: {
        MarketFrame: false,
        MarketPlanTab: false,
        ElementSettingContainer: {
          template: '<div><slot name="setting-title" /><slot name="setting-content" /></div>',
        },
        ...stubs,
      },
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  return wrapper;
}

async function savedPayloadAfterAdvancing() {
  const wrapper = await mountThePlan();

  wrapper.findComponent(ElementMarketDates).vm.$emit('update:setupObject', PLANNED_SETUP);
  await wrapper.vm.$nextTick();

  serveMarket(api.get, SERVER_MARKET_AFTER_TRANSITION);
  await useMarketStore().refresh();
  await vi.advanceTimersByTimeAsync(0);

  await vi.advanceTimersByTimeAsync(1000);
  expect(api.put).toHaveBeenCalled();
  return { wrapper, saved: api.put.mock.calls[0][1] };
}

describe('advancing a phase does not discard the organizer\u2019s unsaved plan', () => {
  it('the next save still carries the assignment options the organizer typed', async () => {
    const { saved } = await savedPayloadAfterAdvancing();

    expect(saved.setupObject.assignmentOptions).toEqual({
      maxAssignmentsPerVendor: 2,
      maxHalfTableProportionPerSection: 100,
    });
  });

  it('the next save still carries the tiers and sections that were planned', async () => {
    const { saved } = await savedPayloadAfterAdvancing();

    expect(saved.setupObject.sections).toHaveLength(1);
    expect(saved.setupObject.tiers[0].name).toBe('Gold');
  });

  it('still takes the new phase from the server, which is what the transition decided', async () => {
    const wrapper = await mountThePlan();

    serveMarket(api.get, SERVER_MARKET_AFTER_TRANSITION);
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect(wrapper.findComponent(PhaseRail).props('market')?.phase).toBe('applications');
  });
});

describe('a move over a plan that did not save', () => {
  async function openOverAFailedSave() {
    serveMarket(api.get, { ...SAVED_DRAFT, intakeMode: 'form' });
    api.put.mockRejectedValue({ isAxiosError: true, response: undefined });
    const wrapper = await mountThePlan({ PhaseRail: false, teleport: true });

    wrapper.findComponent(ElementMarketDates).vm.$emit('update:setupObject', PLANNED_SETUP);
    await wrapper.vm.$nextTick();
    wrapper.findComponent(OpenApplicationsDialog).vm.$emit('chosen', false);
    await vi.advanceTimersByTimeAsync(0);
    return wrapper;
  }

  it('posts no transition, and the rail says why', async () => {
    const wrapper = await openOverAFailedSave();

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="phase-rail-error"]').text()).toBe(
      'The market did not move, because the plan did not save. ' +
        'You seem to be offline. Check the connection and try again.',
    );
  });

  it('posts the transition once the plan saves', async () => {
    serveMarket(api.get, { ...SAVED_DRAFT, intakeMode: 'form' });
    const wrapper = await mountThePlan({ PhaseRail: false, teleport: true });

    wrapper.findComponent(ElementMarketDates).vm.$emit('update:setupObject', PLANNED_SETUP);
    await wrapper.vm.$nextTick();
    wrapper.findComponent(OpenApplicationsDialog).vm.$emit('chosen', false);
    await vi.advanceTimersByTimeAsync(0);

    expect(api.post).toHaveBeenCalledWith('/markets/market-1/transition', {
      toPhase: 'applications',
    });
  });
});
