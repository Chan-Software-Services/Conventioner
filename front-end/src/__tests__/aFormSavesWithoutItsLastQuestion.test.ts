import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import MarketFormTab from '@/components/market/MarketFormTab.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import type { ApplicationForm, FormField } from '@/assets/types/datatypes';
import { MARKET_ID, marketRoute, marketRouter, serveMarket } from './support/marketScreen';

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

const FORM_URL = `/markets/${MARKET_ID}/application-form`;
const ADD_A_FIELD =
  'This form already asks the essential questions. Add a field to save one of your own.';
const WEBSITE: FormField = {
  key: 'website',
  label: 'Website',
  type: 'text',
  required: false,
  options: [],
  order: 0,
};
const JUST_ADDED: FormField = { ...WEBSITE, key: '', label: '' };

function form(...fields: FormField[]): ApplicationForm {
  return { fields, unaskedEssentials: [] };
}

type Sent = ApplicationForm & { formRevision: number };

function serveStoredForm(stored: ApplicationForm) {
  serveMarket(
    api.get,
    {
      id: MARKET_ID,
      name: 'Riverside',
      setupObject: {
        priority: [],
        marketDates: [],
        tiers: [],
        locations: [],
        sections: [],
        assignmentOptions: {},
      },
      applicationForm: stored,
      applicationFormLockReason: null,
    },
    (url) => formApi(url),
  );
  formApi.mockResolvedValue({
    data: { application_form: stored, essential_options: null, formRevision: 4 },
  });
  api.put.mockImplementation((_url: string, body: Sent) => {
    const { formRevision, ...saved } = body;
    return Promise.resolve({ data: { application_form: saved, formRevision: formRevision + 1 } });
  });
}

async function openYourQuestions() {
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
  await flushPromises();
  await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof openYourQuestions>>;

async function leaveTheQuestionsAs(wrapper: Wrapper, edited: ApplicationForm) {
  wrapper.findComponent(FormBuilder).vm.$emit('update:applicationForm', edited);
  await flushPromises();
}

const saveButton = (wrapper: Wrapper) => wrapper.get('[data-testid="form-builder-save-button"]');
const saveIsHeld = (wrapper: Wrapper) => saveButton(wrapper).attributes('disabled') !== undefined;
const saveHint = (wrapper: Wrapper) => wrapper.find('[data-testid="form-builder-save-hint"]');
const sent = (): Sent[] => api.put.mock.calls.map(([, body]) => body as Sent);

beforeEach(() => {
  setActivePinia(createPinia());
  formApi.mockReset();
  api.get.mockReset();
  api.put.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('a form saves without its last question', () => {
  it('offers Save once the last stored question is removed, and does not ask for a field', async () => {
    serveStoredForm(form(WEBSITE));
    const wrapper = await openYourQuestions();

    await leaveTheQuestionsAs(wrapper, form());

    expect(saveIsHeld(wrapper)).toBe(false);
    expect(saveHint(wrapper).exists()).toBe(false);
  });

  it('saves the form with no question of its own, then has nothing left to save', async () => {
    serveStoredForm(form(WEBSITE));
    const wrapper = await openYourQuestions();
    await leaveTheQuestionsAs(wrapper, form());

    await saveButton(wrapper).trigger('click');
    await flushPromises();

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put.mock.calls[0][0]).toBe(FORM_URL);
    expect(sent()[0]).toMatchObject({ fields: [], formRevision: 4 });
    expect(wrapper.get('[data-testid="form-builder-save-success"]').text()).toBe('Saved');
    expect(saveIsHeld(wrapper)).toBe(true);
    await saveButton(wrapper).trigger('click');
    await flushPromises();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('holds Save on a form stored with no question of its own, and says to add a field', async () => {
    serveStoredForm(form());
    const wrapper = await openYourQuestions();

    expect(saveIsHeld(wrapper)).toBe(true);
    expect(saveHint(wrapper).text()).toBe(ADD_A_FIELD);
  });

  it('holds Save while a field added in place of the removed one is still empty', async () => {
    serveStoredForm(form(WEBSITE));
    const wrapper = await openYourQuestions();

    await leaveTheQuestionsAs(wrapper, form(JUST_ADDED));

    expect(saveIsHeld(wrapper)).toBe(true);
    expect(saveHint(wrapper).text()).toBe('Give every field a label to save this form.');
  });
});
