import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { AxiosError } from 'axios';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import MarketFormTab from '@/components/market/MarketFormTab.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import EssentialFieldsPanel from '@/components/application/EssentialFieldsPanel.vue';
import type { ApplicationForm, FormField } from '@/assets/types/datatypes';
import { MARKET_CHANGED_CODE } from '@/utils/api';
import { useMarketStore } from '@/stores/market';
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
const SENTENCE =
  'This market changed while you were working on it, so your change was not saved. ' +
  'Reload to see the latest, then make your change again.';
const LOCK = 'Only while the market is in draft phase.';

function field(key: string, label: string, order: number): FormField {
  return { key, label, type: 'text', required: false, options: [], order };
}
const SHOP = field('shop_name', 'Shop', 0);
const WEBSITE = field('website', 'Website', 1);
const PITCH: FormField = {
  ...field('pitch', 'Pitch', 2),
  type: 'select',
  options: ['Indoors', 'Outdoors'],
};

function form(fields: FormField[], unaskedEssentials: string[] = []): ApplicationForm {
  return { fields, unaskedEssentials };
}

function formRead(applicationForm: ApplicationForm, formRevision: number) {
  return { data: { application_form: applicationForm, essential_options: null, formRevision } };
}

function serve(applicationForm: ApplicationForm, applicationFormLockReason: string | null = null) {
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
      applicationForm,
      applicationFormLockReason,
    },
    (url) => formApi(url),
  );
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
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountOnFormTab>>;

type Sent = ApplicationForm & { formRevision: number };

function heldPuts() {
  let out = 0;
  let most = 0;
  const pending: {
    resolve: (storedFields?: FormField[]) => void;
    reject: (err: unknown) => void;
  }[] = [];
  api.put.mockImplementation(
    (_url: string, body: Sent) =>
      new Promise((resolve, reject) => {
        out += 1;
        most = Math.max(most, out);
        pending.push({
          resolve: (storedFields = body.fields) => {
            out -= 1;
            const { formRevision, ...stored } = body;
            const applicationForm = { ...stored, fields: storedFields };
            resolve({
              data: { application_form: applicationForm, formRevision: formRevision + 1 },
            });
          },
          reject: (err) => {
            out -= 1;
            reject(err);
          },
        });
      }),
  );
  return {
    most: () => most,
    out: () => out,
    answer: async (storedFields?: FormField[]) => {
      pending.shift()!.resolve(storedFields);
      await flushPromises();
    },
    refuse: async (err: unknown) => {
      pending.shift()!.reject(err);
      await flushPromises();
    },
  };
}

const sent = (): Sent[] => api.put.mock.calls.map(([, body]) => body as Sent);
const formReads = () => formApi.mock.calls.filter(([url]) => url === FORM_URL).length;

function panel(wrapper: Wrapper) {
  return wrapper.findComponent(EssentialFieldsPanel);
}
async function tick(wrapper: Wrapper, key: string, unasked = true) {
  panel(wrapper).vm.$emit('toggleUnasked', key, unasked);
  await flushPromises();
}
const unaskedShown = (wrapper: Wrapper) => panel(wrapper).props('options').unasked ?? [];

async function openStep(wrapper: Wrapper, step: 'essentials' | 'questions') {
  await wrapper.get(`[data-testid="form-step-${step}"]`).trigger('click');
  await flushPromises();
}
async function editQuestions(wrapper: Wrapper, edited: ApplicationForm) {
  wrapper.findComponent(FormBuilder).vm.$emit('update:applicationForm', edited);
  await flushPromises();
}
const questionsOf = (wrapper: Wrapper) =>
  (wrapper.findComponent(FormBuilder).props('applicationForm') as ApplicationForm).fields;
const questionsShown = (wrapper: Wrapper) => questionsOf(wrapper).map((f) => f.key);
const saveButton = (wrapper: Wrapper) => wrapper.get('[data-testid="form-builder-save-button"]');
const saysSaved = (wrapper: Wrapper) =>
  wrapper.find('[data-testid="form-builder-save-success"]').exists();
const saysUnsaved = (wrapper: Wrapper) =>
  wrapper.findComponent(MarketFormTab).emitted<[boolean]>('unsaved')!.at(-1)![0];

async function savingTheForm(fields: FormField[]) {
  serve(form([SHOP]));
  formApi.mockResolvedValue(formRead(form([SHOP]), 4));
  const puts = heldPuts();
  const wrapper = await mountOnFormTab();
  await openStep(wrapper, 'questions');
  await editQuestions(wrapper, form(fields));
  await saveButton(wrapper).trigger('click');
  await flushPromises();
  return { wrapper, puts };
}

const saveSaid = (wrapper: Wrapper) => wrapper.get('[data-testid="form-builder-save-said"]').text();

function asTheServerWrites({ key, label, type, required, options, order }: FormField) {
  return { helpText: null, key, label, options, order, required, type } as unknown as FormField;
}

function marketChanged() {
  return Object.assign(new AxiosError('refused'), {
    response: { status: 409, data: { error: SENTENCE, code: MARKET_CHANGED_CODE } },
  });
}
function offline() {
  return Object.assign(new AxiosError('Network Error'), { code: 'ERR_NETWORK' });
}

beforeEach(() => {
  setActivePinia(createPinia());
  formApi.mockReset();
  api.get.mockReset();
  api.put.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('the form tab sends one whole-form save at a time', () => {
  it('sends a second quick tick when the first answers, at its revision, with both choices', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();

    await tick(wrapper, 'a');
    expect(unaskedShown(wrapper)).toEqual(['a']);
    expect(wrapper.get('[data-testid="form-builder-saving"]').text()).toBe('Saving…');
    await tick(wrapper, 'b');
    expect(unaskedShown(wrapper)).toEqual(['a', 'b']);
    expect(puts.out()).toBe(1);

    await puts.answer();
    expect(puts.out()).toBe(1);
    await puts.answer();

    expect(puts.most()).toBe(1);
    expect(sent().map((body) => body.formRevision)).toEqual([4, 5]);
    expect(sent().map((body) => body.unaskedEssentials)).toEqual([['a'], ['a', 'b']]);
    expect(api.put.mock.calls.every(([url]) => url === FORM_URL)).toBe(true);
    expect(unaskedShown(wrapper)).toEqual(['a', 'b']);
    expect(wrapper.get('[data-testid="form-builder-save-success"]').text()).toBe('Saved');
  });

  it('sends a tick made while Save form is out when it answers, with the questions it saved', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();
    await openStep(wrapper, 'questions');
    await editQuestions(wrapper, form([SHOP, WEBSITE]));
    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();
    const button = wrapper.get('[data-testid="form-builder-save-button"]');
    expect(button.text()).toBe('Saving…');
    expect(button.attributes('disabled')).toBeDefined();

    await openStep(wrapper, 'essentials');
    await tick(wrapper, 'a');
    expect(puts.out()).toBe(1);
    expect(unaskedShown(wrapper)).toEqual(['a']);

    await puts.answer();
    expect(unaskedShown(wrapper)).toEqual(['a']);
    await puts.answer();

    expect(puts.most()).toBe(1);
    expect(sent().map((body) => body.formRevision)).toEqual([4, 5]);
    expect(sent()[1].fields.map((f) => f.key)).toEqual(['shop_name', 'website']);
    expect(sent()[1].unaskedEssentials).toEqual(['a']);
    await openStep(wrapper, 'questions');
    expect(questionsShown(wrapper)).toEqual(['shop_name', 'website']);
  });

  it.each([
    {
      change: 'a label changed',
      typed: [{ ...SHOP, label: 'Shop name' }, WEBSITE, PITCH],
    },
    {
      change: 'a question added',
      typed: [SHOP, WEBSITE, PITCH, field('notes', 'Notes', 3)],
    },
    {
      change: 'a question removed',
      typed: [SHOP, { ...PITCH, order: 1 }],
    },
    {
      change: 'an option edited',
      typed: [SHOP, WEBSITE, { ...PITCH, options: ['Indoors', 'On the lawn'] }],
    },
  ])('keeps $change while Save form is out, as unsaved work', async ({ typed }) => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE, PITCH]);

    await editQuestions(wrapper, form(typed));
    await puts.answer();

    expect(questionsOf(wrapper)).toEqual(typed);
    expect(saysUnsaved(wrapper)).toBe(true);
    expect(saysSaved(wrapper)).toBe(false);
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined();
  });

  it('adopts the whole answer to Save form when nothing was typed while it was out', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, { ...WEBSITE, label: ' Website ' }]);

    await puts.answer([SHOP, WEBSITE]);

    expect(questionsOf(wrapper)).toEqual([SHOP, WEBSITE]);
    expect(saysUnsaved(wrapper)).toBe(false);
    expect(saysSaved(wrapper)).toBe(true);
  });

  it('takes what the server tidied in the questions not touched while Save form was out', async () => {
    const spaced = { ...PITCH, options: [' Indoors ', 'Outdoors'] };
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE, spaced]);

    await editQuestions(wrapper, form([SHOP, { ...WEBSITE, label: 'Site' }, spaced]));
    await puts.answer([SHOP, WEBSITE, PITCH]);

    expect(questionsOf(wrapper)).toEqual([SHOP, { ...WEBSITE, label: 'Site' }, PITCH]);
  });

  it('sends what was typed while Save form was out with the next Save form, at its revision', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE]);
    const typed = [SHOP, { ...WEBSITE, label: 'Site' }];
    await editQuestions(wrapper, form(typed));
    await puts.answer();

    await saveButton(wrapper).trigger('click');
    await flushPromises();
    await puts.answer();

    expect(sent().map((body) => body.formRevision)).toEqual([4, 5]);
    expect(sent()[1].fields).toEqual(typed);
    expect(saysUnsaved(wrapper)).toBe(false);
    expect(saysSaved(wrapper)).toBe(true);
  });

  it('keeps a question and a tick both made while Save form is out', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE]);
    await editQuestions(wrapper, form([SHOP, { ...WEBSITE, label: 'Site' }]));
    await openStep(wrapper, 'essentials');
    await tick(wrapper, 'a');

    await puts.answer();
    await puts.answer();

    expect(sent()[1].fields).toEqual([SHOP, WEBSITE]);
    expect(unaskedShown(wrapper)).toEqual(['a']);
    await openStep(wrapper, 'questions');
    expect(questionsOf(wrapper).map((f) => f.label)).toEqual(['Shop', 'Site']);
    expect(saysUnsaved(wrapper)).toBe(true);
    expect(saysSaved(wrapper)).toBe(false);
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined();
  });

  it('says a tick is saved after a Save form that left newer questions', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE]);
    await editQuestions(wrapper, form([SHOP, { ...WEBSITE, label: 'Site' }]));
    await puts.answer();

    await openStep(wrapper, 'essentials');
    await tick(wrapper, 'a');
    await puts.answer();

    expect(saysSaved(wrapper)).toBe(true);
    expect(saveSaid(wrapper)).toBe('Saved');
    expect(saysUnsaved(wrapper)).toBe(true);
  });

  it('says a tick is saved after a later Save form was refused and the form read again', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE]);
    await editQuestions(wrapper, form([SHOP, { ...WEBSITE, label: 'Site' }]));
    await puts.answer();
    formApi.mockResolvedValue(formRead(form([SHOP, WEBSITE]), 6));
    await saveButton(wrapper).trigger('click');
    await flushPromises();
    await puts.refuse(marketChanged());

    await editQuestions(wrapper, form([SHOP, WEBSITE, field('notes', 'Notes', 2)]));
    await openStep(wrapper, 'essentials');
    await tick(wrapper, 'a');
    await puts.answer();

    expect(saysSaved(wrapper)).toBe(true);
    expect(saveSaid(wrapper)).toBe('Saved');
    expect(saysUnsaved(wrapper)).toBe(true);
  });

  it('does not read as unsaved once a change made while Save form was out is typed back', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, { ...WEBSITE, helpText: undefined }]);
    const relabelled = (label: string) =>
      form(questionsOf(wrapper).map((f) => (f.key === 'website' ? { ...f, label } : f)));
    await editQuestions(wrapper, relabelled('Site'));
    await puts.answer([SHOP, WEBSITE].map(asTheServerWrites));

    await editQuestions(wrapper, relabelled('Website'));

    expect(saysUnsaved(wrapper)).toBe(false);
  });

  it('a tick never sends questions not yet saved', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();
    await openStep(wrapper, 'questions');
    await editQuestions(wrapper, form([SHOP, WEBSITE]));
    await openStep(wrapper, 'essentials');

    await tick(wrapper, 'a');
    await puts.answer();

    expect(sent()[0].fields.map((f) => f.key)).toEqual(['shop_name']);
    await openStep(wrapper, 'questions');
    expect(questionsShown(wrapper)).toEqual(['shop_name', 'website']);
  });

  it('a tick refused as the market changed reads the form again, as Save form does, and says why', async () => {
    serve(form([SHOP]));
    formApi
      .mockResolvedValueOnce(formRead(form([SHOP]), 4))
      .mockResolvedValue(formRead(form([SHOP, WEBSITE]), 5));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();

    await tick(wrapper, 'a');
    await puts.refuse(marketChanged());

    expect(formReads()).toBe(2);
    expect(wrapper.get('[data-testid="form-builder-save-error"]').text()).toBe(SENTENCE);
    expect(unaskedShown(wrapper)).toEqual([]);
    await tick(wrapper, 'b');
    expect(wrapper.find('[data-testid="form-builder-save-error"]').exists()).toBe(false);
    await puts.answer();
    expect(sent().map((body) => body.formRevision)).toEqual([4, 5]);
    expect(sent()[1].fields.map((f) => f.key)).toEqual(['shop_name', 'website']);
  });

  it('a failed tick puts the box back, says why and keeps the questions not yet saved', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();
    await openStep(wrapper, 'questions');
    await editQuestions(wrapper, form([SHOP, WEBSITE]));
    await openStep(wrapper, 'essentials');

    await tick(wrapper, 'a');
    await tick(wrapper, 'b');
    await puts.refuse(offline());

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(unaskedShown(wrapper)).toEqual([]);
    expect(wrapper.get('[data-testid="form-builder-save-error"]').text()).not.toBe('');
    expect(formReads()).toBe(1);
    await openStep(wrapper, 'questions');
    expect(questionsShown(wrapper)).toEqual(['shop_name', 'website']);
  });

  it('a tick with no sentence of its own says the form was not saved', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();

    await tick(wrapper, 'a');
    await puts.refuse(new Error('boom'));

    expect(wrapper.get('[data-testid="form-builder-save-error"]').text()).toBe(
      'The form was not saved.',
    );
  });

  it('drops a waiting tick when the form locks while the save before it is out', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();

    await tick(wrapper, 'a');
    await tick(wrapper, 'b');
    serve(form([SHOP]), LOCK);
    let answerRead: () => void = () => {};
    formApi.mockReturnValue(
      new Promise((resolve) => (answerRead = () => resolve(formRead(form([SHOP], ['a']), 5)))),
    );
    await useMarketStore().refresh();
    await flushPromises();
    await puts.answer();

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(sent()[0].unaskedEssentials).toEqual(['a']);
    expect(unaskedShown(wrapper)).toEqual(['a']);
    answerRead();
    await flushPromises();
    expect(unaskedShown(wrapper)).toEqual(['a']);
  });

  it('adopts the whole answer to Save form when the form locked while it was out', async () => {
    const { wrapper, puts } = await savingTheForm([SHOP, WEBSITE]);
    await editQuestions(wrapper, form([SHOP, { ...WEBSITE, label: 'Site' }]));
    serve(form([SHOP]), LOCK);
    await useMarketStore().refresh();
    await flushPromises();
    expect(formReads()).toBe(2);

    await puts.answer();

    expect(questionsOf(wrapper)).toEqual([SHOP, WEBSITE]);
    expect(saysUnsaved(wrapper)).toBe(false);
  });

  it('sends a waiting tick when the tab is left', async () => {
    serve(form([SHOP]));
    formApi.mockResolvedValue(formRead(form([SHOP]), 4));
    const puts = heldPuts();
    const wrapper = await mountOnFormTab();

    await tick(wrapper, 'a');
    await tick(wrapper, 'b');
    wrapper.unmount();
    await puts.answer();

    expect(api.put).toHaveBeenCalledTimes(2);
    expect(sent()[1]).toMatchObject({ formRevision: 5, unaskedEssentials: ['a', 'b'] });
  });
});
