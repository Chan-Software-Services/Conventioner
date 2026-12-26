import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { AxiosError } from 'axios';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import MarketFormTab from '@/components/market/MarketFormTab.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import EssentialFieldsPanel from '@/components/application/EssentialFieldsPanel.vue';
import ElementMarketDates from '@/components/elements/ElementMarketDates.vue';
import type { ApplicationForm, FormField } from '@/assets/types/datatypes';
import { MARKET_CHANGED_CODE } from '@/utils/api';
import { MARKET_ID, marketRoute, marketRouter, serveMarket } from './support/marketScreen';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
const routing = vi.hoisted(() => ({ page: 'form' }));

vi.mock('vue-router', () => ({
  useRouter: () => marketRouter(),
  useRoute: () => reactive(marketRoute(routing.page)),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const FORM_URL = `/markets/${MARKET_ID}/application-form`;
const FORM_SAID = '[data-testid="form-builder-save-said"]';
const PLAN_SAID = '[data-testid="market-setup-plan-said"]';
const NOT_SAVED = 'The rules are settled.';
const CHANGED = 'This market changed since you opened it.';
const PLAN = {
  priority: [],
  marketDates: [{ date: '2026-08-01' }],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: {},
};
const WEBSITE: FormField = {
  key: 'website',
  label: 'Website',
  type: 'text',
  required: false,
  options: [],
  order: 0,
};
const STORED: ApplicationForm = { fields: [WEBSITE], unaskedEssentials: [] };

function serveTheMarket() {
  serveMarket(
    api.get,
    {
      id: MARKET_ID,
      name: 'Riverside',
      phase: 'draft',
      setupObject: PLAN,
      applicationForm: STORED,
      applicationFormLockReason: null,
    },
    (url) =>
      Promise.resolve({
        data:
          url === FORM_URL
            ? { application_form: STORED, essential_options: null, formRevision: 4 }
            : {},
      }),
  );
}

function heldPut() {
  const held: { answer: () => void; refuse: (err: unknown) => void }[] = [];
  api.put.mockImplementation(
    (_url: string, body: Record<string, unknown>) =>
      new Promise((resolve, reject) => {
        held.push({
          answer: () => resolve({ data: { application_form: body, formRevision: 5 } }),
          refuse: reject,
        });
      }),
  );
  return {
    answer: async () => {
      held.shift()!.answer();
      await flushPromises();
    },
    refuse: async (err: unknown) => {
      held.shift()!.refuse(err);
      await flushPromises();
    },
  };
}

function refused() {
  return Object.assign(new AxiosError('refused'), {
    response: { status: 400, data: { error: NOT_SAVED } },
  });
}

function metAChangedMarket() {
  return Object.assign(new AxiosError('changed'), {
    response: { status: 409, data: { error: CHANGED, code: MARKET_CHANGED_CODE } },
  });
}

function heldReadOfTheForm() {
  const served = api.get.getMockImplementation()!;
  let answer = () => {};
  api.get.mockImplementation((url: string, ...rest: unknown[]) =>
    url === FORM_URL
      ? new Promise((resolve) => {
          answer = () =>
            resolve({
              data: { application_form: STORED, essential_options: null, formRevision: 6 },
            });
        })
      : served(url, ...rest),
  );
  return {
    answer: async () => {
      answer();
      await flushPromises();
    },
  };
}

function eachWordingOf(region: Element) {
  const said: string[] = [];
  const observer = new MutationObserver(() => said.push(region.textContent?.trim() ?? ''));
  observer.observe(region, { childList: true, characterData: true, subtree: true });
  return { said, stop: () => observer.disconnect() };
}

function mountTheMarket() {
  return mount(MarketSetupView, {
    shallow: true,
    global: {
      stubs: {
        MarketFrame: false,
        MarketFormTab: false,
        MarketPlanTab: false,
        PlanSaveStatus: false,
        StepHeader: false,
        ElementSettingContainer: {
          template: '<div><slot name="setting-title" /><slot name="setting-content" /></div>',
        },
      },
    },
  });
}

type Wrapper = ReturnType<typeof mountTheMarket>;

async function openTheFormTab(step: 'essentials' | 'questions') {
  routing.page = 'form';
  const wrapper = mountTheMarket();
  await vi.waitFor(() => expect(wrapper.findComponent(MarketFormTab).exists()).toBe(true));
  await flushPromises();
  await wrapper.get(`[data-testid="form-step-${step}"]`).trigger('click');
  await flushPromises();
  return wrapper;
}

async function openThePlan() {
  routing.page = 'setup';
  const wrapper = mountTheMarket();
  await vi.waitFor(() => expect(wrapper.findComponent(ElementMarketDates).exists()).toBe(true));
  await flushPromises();
  return wrapper;
}

async function editThePlan(wrapper: Wrapper) {
  wrapper.findComponent(ElementMarketDates).vm.$emit('update:setupObject', {
    ...PLAN,
    marketDates: [{ date: '2026-08-02' }],
  });
  await flushPromises();
  await vi.advanceTimersByTimeAsync(1000);
}

function politeRegion(wrapper: Wrapper, selector: string) {
  const region = wrapper.get(selector);
  expect(region.attributes('aria-live')).toBe('polite');
  return region;
}

function liveRegionsSaying(wrapper: Wrapper, words: string): Element[] {
  return wrapper
    .findAll('[aria-live], [role="alert"], [role="status"]')
    .filter((region) => region.text().includes(words))
    .map((region) => region.element);
}

beforeEach(() => {
  setActivePinia(createPinia());
  api.get.mockReset();
  api.put.mockReset();
  api.post.mockReset();
  api.post.mockResolvedValue({ data: {} });
  serveTheMarket();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
enableAutoUnmount(afterEach);

describe('a save on the Form tab is said to a screen reader', () => {
  it('says "Saving…" and then "Saved" of a ticked "Ask this", in a region that was there before', async () => {
    const put = heldPut();
    const wrapper = await openTheFormTab('essentials');
    const region = politeRegion(wrapper, FORM_SAID);
    expect(region.text()).toBe('');

    wrapper.findComponent(EssentialFieldsPanel).vm.$emit('toggleUnasked', 'a', true);
    await flushPromises();
    expect(region.text()).toBe('Saving…');

    await put.answer();
    expect(region.text()).toBe('Saved');
    expect(wrapper.get(FORM_SAID).element).toBe(region.element);
  });

  it('says "Saving…" and then "Saved" of "Save form", in a region that was there before', async () => {
    const put = heldPut();
    const wrapper = await openTheFormTab('questions');
    const region = politeRegion(wrapper, FORM_SAID);
    expect(region.text()).toBe('');
    wrapper
      .findComponent(FormBuilder)
      .vm.$emit('update:applicationForm', { fields: [], unaskedEssentials: [] });
    await flushPromises();

    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();
    expect(region.text()).toBe('Saving…');

    await put.answer();
    expect(region.text()).toBe('Saved');
    expect(wrapper.get(FORM_SAID).element).toBe(region.element);
  });

  it('says why a save did not land, in that one region', async () => {
    const put = heldPut();
    const wrapper = await openTheFormTab('essentials');
    const region = politeRegion(wrapper, FORM_SAID);

    wrapper.findComponent(EssentialFieldsPanel).vm.$emit('toggleUnasked', 'a', true);
    await flushPromises();
    await put.refuse(refused());

    expect(wrapper.get('[data-testid="form-builder-save-error"]').text()).toBe(NOT_SAVED);
    expect(liveRegionsSaying(wrapper, NOT_SAVED)).toEqual([region.element]);
  });

  it('says once that a save met a changed market, through the read of the form that follows', async () => {
    const put = heldPut();
    const wrapper = await openTheFormTab('essentials');
    const region = politeRegion(wrapper, FORM_SAID);
    wrapper.findComponent(EssentialFieldsPanel).vm.$emit('toggleUnasked', 'a', true);
    await flushPromises();
    const read = heldReadOfTheForm();
    const wordings = eachWordingOf(region.element);

    await put.refuse(metAChangedMarket());
    await read.answer();
    wordings.stop();

    expect(wrapper.get('[data-testid="form-builder-save-error"]').text()).toBe(CHANGED);
    expect(wordings.said.filter((words) => words !== '')).toEqual([CHANGED]);
  });
});

describe('a save of the plan is said to a screen reader', () => {
  beforeEach(() => vi.useFakeTimers());

  it('says "Saving…" and then "Plan saved", in a region that was there before', async () => {
    const put = heldPut();
    const wrapper = await openThePlan();
    const region = politeRegion(wrapper, PLAN_SAID);
    expect(region.text()).toBe('');

    await editThePlan(wrapper);
    expect(region.text()).toBe('Saving…');

    await put.answer();
    expect(region.text()).toBe('Plan saved');
    expect(wrapper.get(PLAN_SAID).element).toBe(region.element);
  });

  it('leaves a refusal to its alert, which says it once', async () => {
    const put = heldPut();
    const wrapper = await openThePlan();
    const region = politeRegion(wrapper, PLAN_SAID);

    await editThePlan(wrapper);
    await put.refuse(refused());

    const alert = wrapper.get('[data-testid="market-setup-plan-refused"]');
    expect(alert.attributes('role')).toBe('alert');
    expect(alert.text()).toContain(NOT_SAVED);
    expect(region.text()).toBe('');
    expect(liveRegionsSaying(wrapper, NOT_SAVED)).toEqual([alert.element]);
  });

  it('leaves a save that failed on the way to its alert, which says it once', async () => {
    const put = heldPut();
    const wrapper = await openThePlan();
    const region = politeRegion(wrapper, PLAN_SAID);

    await editThePlan(wrapper);
    await put.refuse(Object.assign(new AxiosError('Network Error'), { code: 'ERR_NETWORK' }));

    const sentence = wrapper.get('[data-testid="market-setup-plan-save-error"]').text();
    expect(sentence).not.toBe('');
    expect(region.text()).toBe('');
    expect(liveRegionsSaying(wrapper, sentence)).toHaveLength(1);
  });
});
