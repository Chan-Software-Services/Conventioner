import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import MarketFormTab from '@/components/market/MarketFormTab.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import type { ApplicationForm } from '@/assets/types/datatypes';
import { MARKET_ID, marketRoute, marketRouter, serveMarket } from './support/marketScreen';
import { useMarketStore } from '@/stores/market';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
const formApi = vi.hoisted(() => vi.fn());

vi.mock('vue-router', () => ({
  useRouter: () => marketRouter(),
  useRoute: () => marketRoute('form'),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}));

vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const EMPTY_SETUP_OBJECT = {
  priority: [],
  marketDates: [],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: {},
};

function storeMarket(applicationForm: ApplicationForm | null, lockReason: string | null = null) {
  serveMarket(
    api.get,
    {
      id: MARKET_ID,
      name: 'Riverside',
      setupObject: EMPTY_SETUP_OBJECT,
      applicationForm,
      applicationFormLockReason: lockReason,
    },
    (url) => formApi(url),
  );
}

function formWith(key: string, label: string): ApplicationForm {
  return {
    fields: [{ key, label, type: 'text', required: false, options: [], order: 0 }],
  };
}

async function mountOnFormTab() {
  const wrapper = mount(MarketSetupView, {
    shallow: true,
    global: {
      stubs: {
        MarketFrame: false,
        MarketFormTab: false,
        StepHeader: false,
        ElementSettingContainer: {
          template: '<div><slot name="setting-title" /><slot name="setting-content" /></div>',
        },
      },
    },
  });
  await vi.waitFor(() => expect(wrapper.findComponent(MarketFormTab).exists()).toBe(true));
  await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
  return wrapper;
}

const builderOf = (wrapper: ReturnType<typeof mount>) => wrapper.findComponent(FormBuilder);

beforeEach(() => {
  setActivePinia(createPinia());
  formApi.mockReset();
  api.get.mockReset();
  api.put.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('MarketSetupView application form', () => {
  it('keeps the builder read-only until the server has reported the lock state', async () => {
    storeMarket(formWith('shop_name', 'Shop'));
    let resolveGet: (value: unknown) => void = () => {};
    formApi.mockReturnValue(
      new Promise((resolve) => {
        resolveGet = resolve;
      }),
    );

    const wrapper = await mountOnFormTab();

    expect(builderOf(wrapper).props('readonly')).toBe(true);
    expect(wrapper.find('[data-testid="form-builder-save-button"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="form-builder-loading"]').exists()).toBe(true);

    resolveGet({ data: { application_form: formWith('shop_name', 'Shop') } });
    await flushPromises();

    expect(builderOf(wrapper).props('readonly')).toBe(false);
    expect(wrapper.find('[data-testid="form-builder-save-button"]').exists()).toBe(true);
  });

  it('never offers to edit a locked form, even for an instant', async () => {
    storeMarket(formWith('shop_name', 'Shop'), 'Applications have been submitted.');
    formApi.mockResolvedValue({ data: { application_form: formWith('shop_name', 'Shop') } });

    const wrapper = await mountOnFormTab();
    expect(builderOf(wrapper).props('readonly')).toBe(true);

    await flushPromises();

    expect(builderOf(wrapper).props('readonly')).toBe(true);
    expect(wrapper.get('[data-testid="form-builder-lock-banner"]').text()).toContain(
      'Applications have been submitted.',
    );
  });

  it('follows the lock the moment the market changes, without leaving the tab', async () => {
    storeMarket(formWith('shop_name', 'Shop'));
    formApi.mockResolvedValue({ data: { application_form: formWith('shop_name', 'Shop') } });
    const wrapper = await mountOnFormTab();
    await flushPromises();
    expect(builderOf(wrapper).props('readonly')).toBe(false);

    storeMarket(formWith('shop_name', 'Shop'), 'Only while the market is in draft phase.');
    await useMarketStore().refresh();
    await flushPromises();
    expect(builderOf(wrapper).props('readonly')).toBe(true);
    expect(wrapper.get('[data-testid="form-builder-lock-banner"]').text()).toContain(
      'Only while the market is in draft phase.',
    );

    storeMarket(formWith('shop_name', 'Shop'));
    await useMarketStore().refresh();
    await flushPromises();
    expect(builderOf(wrapper).props('readonly')).toBe(false);
    expect(wrapper.find('[data-testid="form-builder-lock-banner"]').exists()).toBe(false);
  });

  it('does not reclassify an auto-derived key as hand-edited when the form is saved', async () => {
    storeMarket(null);
    formApi.mockResolvedValue({ data: { application_form: null } });

    const wrapper = await mountOnFormTab();
    await flushPromises();

    const typo = formWith('bsuiness_name', 'Bsuiness Name');
    builderOf(wrapper).vm.$emit('update:keyTouched', [false]);
    builderOf(wrapper).vm.$emit('update:applicationForm', typo);
    await flushPromises();

    api.put.mockResolvedValue({ data: { application_form: typo } });
    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(builderOf(wrapper).props('keyTouched')).toEqual([false]);
  });

  it('keeps the confirmation up for a full 2s after a save that closely follows another', async () => {
    vi.useFakeTimers();
    const form = formWith('shop_name', 'Shop');
    storeMarket(form);
    formApi.mockResolvedValue({ data: { application_form: form } });
    api.put.mockResolvedValue({ data: { application_form: form } });

    const wrapper = await mountOnFormTab();
    await flushPromises();

    const saved = () => wrapper.find('[data-testid="form-builder-save-success"]').exists();
    const save = async () => {
      await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
      await flushPromises();
    };

    await save();
    expect(saved()).toBe(true);

    vi.advanceTimersByTime(1500);
    await save();
    expect(saved()).toBe(true);

    vi.advanceTimersByTime(900);
    await flushPromises();
    expect(saved()).toBe(true);

    vi.advanceTimersByTime(1100);
    await flushPromises();
    expect(saved()).toBe(false);
  });

  it('treats every key of a form loaded from the server as the organizer own', async () => {
    storeMarket(null);
    formApi.mockResolvedValue({
      data: { application_form: formWith('shop_name', 'Shop') },
    });

    const wrapper = await mountOnFormTab();
    await flushPromises();

    expect(builderOf(wrapper).props('keyTouched')).toEqual([true]);
  });

  it('refuses a phase move while the form has questions not yet saved', async () => {
    const form = formWith('shop_name', 'Shop');
    storeMarket(form);
    formApi.mockResolvedValue({ data: { application_form: form } });
    const wrapper = await mountOnFormTab();
    await flushPromises();
    const refuseMove = () =>
      (wrapper.getComponent(MarketFrame).props('refuseMove') as () => string | null)();

    expect(refuseMove()).toBeNull();

    const added = { fields: [...form.fields, { ...form.fields[0], key: 'theme', order: 1 }] };
    builderOf(wrapper).vm.$emit('update:applicationForm', added);
    await flushPromises();
    expect(refuseMove()).toBe(
      'The market did not move: the form has changes that are not saved. Save form first.',
    );

    api.put.mockResolvedValue({ data: { application_form: added } });
    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();
    expect(refuseMove()).toBeNull();
  });
});
