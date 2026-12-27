import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router';
import { defineComponent, h } from 'vue';

import MarketFormTab from '@/components/market/MarketFormTab.vue';
import UnsavedWorkDialog from '@/components/UnsavedWorkDialog.vue';
import EssentialFieldsPanel from '@/components/application/EssentialFieldsPanel.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import ReviewHighlights from '@/components/application/ReviewHighlights.vue';
import type { ApplicationForm, Market, SetupObject } from '@/assets/types/datatypes';
import { answersRefusing, VIEWER_ANSWERS } from './support/servedAnswers';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const SETUP = {
  priority: [],
  marketDates: [],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: {},
} as unknown as SetupObject;

const FORM: ApplicationForm = {
  fields: [
    {
      key: 'business_name',
      label: 'Business',
      type: 'text',
      required: false,
      options: [],
      order: 0,
    },
  ],
};

function stub(testid: string) {
  return {
    props: ['applicationForm', 'forApplicants', 'readonly'],
    emits: ['update:applicationForm'],
    template: `<div data-testid="${testid}">{{ applicationForm?.fields?.map((f) => f.label).join(',') }}</div>`,
  };
}

beforeEach(() => {
  api.get.mockReset();
  api.get.mockResolvedValue({
    data: { application_form: FORM, essential_options: null, formRevision: 3 },
  });
});

const Blank = defineComponent({ render: () => h('div') });

let router: Router;

async function mountTab(
  market: Partial<Market> = {},
  at = '/markets/market-1/form',
): Promise<VueWrapper> {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/markets/:marketId/:page', component: Blank }],
  });
  await router.push(at);
  await router.isReady();
  const wrapper = mount(MarketFormTab, {
    props: {
      market: {
        id: 'market-1',
        name: 'Riverside',
        intakeMode: 'form',
        applicationForm: FORM,
        applicationFormLockReason: null,
        readOnlyReason: null,
        actionRefusals: answersRefusing(),
        ...market,
      } as Market,
      setupObject: SETUP,
    },
    global: {
      plugins: [router],
      stubs: {
        FormBuilder: stub('stub-builder'),
        FormPreview: stub('stub-preview'),
        EssentialFieldsPanel: { template: '<div data-testid="stub-essentials" />' },
        ReviewHighlights: {
          props: ['disabled'],
          template: '<div data-testid="stub-highlights" />',
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

const shown = (wrapper: VueWrapper, testid: string) =>
  wrapper.find(`[data-testid="${testid}"]`).exists();

const stepLabels = (wrapper: VueWrapper) =>
  wrapper.findAll('[data-testid="form-steps"] .step-label').map((label) => label.text());

function currentStep(wrapper: VueWrapper): string {
  return wrapper.get('[data-testid="form-steps"] [aria-current="step"]').text();
}

describe('the form tab is a sequence of steps', () => {
  it('names all four steps and opens on the essential questions', async () => {
    const wrapper = await mountTab();

    const header = wrapper.get('[data-testid="form-steps"]');
    expect(header.element.tagName).toBe('NAV');
    expect(header.attributes('aria-label')).toBeTruthy();
    expect(stepLabels(wrapper)).toEqual([
      'Essential questions',
      'Your questions',
      'Preview',
      'Review setup',
    ]);
    expect(currentStep(wrapper)).toContain('Essential questions');
    expect(shown(wrapper, 'stub-essentials')).toBe(true);
    expect(shown(wrapper, 'stub-builder')).toBe(false);
  });

  it('moves one step with Next and Back, and never shows the builder beside the preview', async () => {
    const wrapper = await mountTab();
    const seen: string[] = [];

    for (let step = 0; step < 3; step++) {
      await wrapper.get('[data-testid="form-step-next"]').trigger('click');
      seen.push(currentStep(wrapper));
      expect(shown(wrapper, 'stub-builder') && shown(wrapper, 'stub-preview')).toBe(false);
    }
    expect(seen.map((s) => s.replace(/^\d/, ''))).toEqual([
      'Your questions',
      'Preview',
      'Review setup',
    ]);
    expect(shown(wrapper, 'form-step-next')).toBe(false);
    expect(shown(wrapper, 'stub-highlights')).toBe(true);

    await wrapper.get('[data-testid="form-step-back"]').trigger('click');
    expect(currentStep(wrapper)).toContain('Preview');
    expect(shown(wrapper, 'stub-preview')).toBe(true);
  });

  it('reaches any step from the header', async () => {
    const wrapper = await mountTab();

    await wrapper.get('[data-testid="form-step-review"]').trigger('click');
    expect(currentStep(wrapper)).toContain('Review setup');
    await wrapper.get('[data-testid="form-step-essentials"]').trigger('click');
    expect(currentStep(wrapper)).toContain('Essential questions');
    expect(shown(wrapper, 'form-step-back')).toBe(false);
  });

  it('keeps an unsaved edit while the organizer moves between steps', async () => {
    const wrapper = await mountTab();
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');

    const edited = { fields: [{ ...FORM.fields[0], label: 'Stall name' }] };
    wrapper.getComponent(FormBuilder).vm.$emit('update:applicationForm', edited);
    await wrapper.get('[data-testid="form-step-preview"]').trigger('click');
    expect(wrapper.get('[data-testid="stub-preview"]').text()).toBe('Stall name');
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');

    expect(wrapper.get('[data-testid="stub-builder"]').text()).toBe('Stall name');
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe('a save on any step says so', () => {
  it('reports the essentials’ Ask this, which saves the moment it is ticked', async () => {
    api.put.mockResolvedValue({ data: { application_form: FORM } });
    const wrapper = await mountTab();
    expect(shown(wrapper, 'form-builder-save-button')).toBe(false);

    wrapper
      .getComponent(EssentialFieldsPanel)
      .vm.$emit('toggleUnasked', 'essential_section_ranking', true);
    await flushPromises();

    expect(wrapper.get('[data-testid="form-builder-save-success"]').text()).toBe('Saved');
    expect(shown(wrapper, 'form-builder-save-button')).toBe(false);
  });
});

describe("a Google Form market's steps (E33/F01/S02)", () => {
  it('are three, with no preview: nobody fills its form in', async () => {
    const wrapper = await mountTab({ intakeMode: 'csv' } as Partial<Market>);

    expect(stepLabels(wrapper)).toEqual(['Essential questions', 'Your questions', 'Review setup']);
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    expect(wrapper.get('[data-testid="form-step-next"]').text()).toBe('Next: Review setup');
    expect(shown(wrapper, 'stub-preview')).toBe(false);
  });

  it('tells the builder nobody reads a hint, so it offers none', async () => {
    const wrapper = await mountTab({ intakeMode: 'csv' } as Partial<Market>);
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');

    expect(wrapper.getComponent(FormBuilder).props('forApplicants')).toBe(false);
  });

  it("leaves a form market's four steps as they were", async () => {
    const wrapper = await mountTab({ intakeMode: 'form' } as Partial<Market>);

    expect(wrapper.findAll('[data-testid="form-steps"] li')).toHaveLength(4);
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    expect(wrapper.getComponent(FormBuilder).props('forApplicants')).toBe(true);
  });
});

describe("a Google Form market's essential questions (E33/F01/S02)", () => {
  const EMPTY = { dates: [], sections: [], tableTypes: [], tiers: [] };

  it('say what the import reads, never what an applicant would see', async () => {
    const { default: EssentialFieldsPanel } =
      await import('@/components/application/EssentialFieldsPanel.vue');
    const csv = mount(EssentialFieldsPanel, { props: { options: EMPTY, forApplicants: false } });
    const form = mount(EssentialFieldsPanel, { props: { options: EMPTY } });

    expect(form.text()).toContain('signs in');
    expect(form.text()).toContain('hidden from applicants');
    expect(csv.text()).not.toContain('signs in');
    expect(csv.text()).not.toContain('hidden from applicants');
    expect(csv.text()).not.toContain('application form asks');
    expect(csv.get('[data-testid="essential-dates-empty"]').text()).toContain('import');
  });

  it('list the built-in business name on either market, with nothing to switch off (T502)', async () => {
    const { default: EssentialFieldsPanel } =
      await import('@/components/application/EssentialFieldsPanel.vue');
    for (const forApplicants of [true, false]) {
      const panel = mount(EssentialFieldsPanel, { props: { options: EMPTY, forApplicants } });
      const item = panel.get('[data-testid="essential-item-business-name"]');

      expect(item.text()).toContain('Business name');
      expect(item.find('input[type="checkbox"]').exists()).toBe(false);
    }
  });
});

describe('a question the market does not ask', () => {
  it('says so in the words every other card describes itself in', async () => {
    const { default: EssentialFieldsPanel } =
      await import('@/components/application/EssentialFieldsPanel.vue');
    const panel = mount(EssentialFieldsPanel, {
      props: {
        options: {
          dates: [],
          sections: [],
          tableTypes: [],
          tiers: [],
          unasked: ['essential_section_ranking', 'essential_request'],
        },
      },
    });
    const description = panel
      .get('[data-testid="essential-item-table-share-email"]')
      .get('p')
      .classes();

    for (const line of ['essential-section-not-asked', 'essential-request-not-asked']) {
      expect(panel.get(`[data-testid="${line}"]`).classes()).toEqual(description);
    }
  });
});

describe('a locked form opens on the review setup (E33/F01/S03)', () => {
  const LOCKED = 'Application form is locked: 1 application has already been submitted.';

  it('opens on Review setup, which stays editable', async () => {
    const wrapper = await mountTab({ applicationFormLockReason: LOCKED });

    expect(currentStep(wrapper)).toContain('Review setup');
    expect(shown(wrapper, 'stub-highlights')).toBe(true);
    expect(shown(wrapper, 'form-builder-lock-banner')).toBe(false);
  });

  it('keeps the earlier steps one click away, read-only and saying why', async () => {
    const wrapper = await mountTab({ applicationFormLockReason: LOCKED });

    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    expect(wrapper.get('[data-testid="form-builder-lock-banner"]').text()).toBe(LOCKED);
    expect(wrapper.getComponent(FormBuilder).props('readonly')).toBe(true);
    expect(shown(wrapper, 'form-builder-save-button')).toBe(false);
  });

  it('opens an editable form on its first step, as before', async () => {
    const wrapper = await mountTab();

    expect(currentStep(wrapper)).toContain('Essential questions');
  });
});

describe('a person who may only read (E33/F01/S03, review)', () => {
  const READ_ONLY = 'You can view this market, but not change it.';
  const READER = { readOnlyReason: READ_ONLY, actionRefusals: VIEWER_ANSWERS };

  it('is offered no control on Review setup, and not told twice', async () => {
    const wrapper = await mountTab({
      applicationFormLockReason: null,
      ...READER,
    } as Partial<Market>);

    expect(currentStep(wrapper)).toContain('Review setup');
    expect(shown(wrapper, 'form-builder-lock-banner')).toBe(false);
    expect(wrapper.getComponent(ReviewHighlights).props('disabled')).toBe(true);
  });

  it("reads the questions as read-only, and is told only the form's own lock", async () => {
    const LOCKED = 'Application form is locked: 1 application has already been submitted.';
    const open = await mountTab(READER as Partial<Market>);
    await open.get('[data-testid="form-step-questions"]').trigger('click');

    expect(shown(open, 'form-builder-lock-banner')).toBe(false);
    expect(open.getComponent(FormBuilder).props('readonly')).toBe(true);

    const locked = await mountTab({
      applicationFormLockReason: LOCKED,
      ...READER,
    } as Partial<Market>);
    await locked.get('[data-testid="form-step-questions"]').trigger('click');

    expect(locked.get('[data-testid="form-builder-lock-banner"]').text()).toBe(LOCKED);
  });

  it('leaves Review setup live for someone who may change the market', async () => {
    const wrapper = await mountTab({ applicationFormLockReason: 'Locked.' });

    expect(wrapper.getComponent(ReviewHighlights).props('disabled')).toBe(false);
  });
});

describe('Back and Next', () => {
  it('start the step they open at the top of the page', async () => {
    const scrolled = vi.spyOn(window, 'scrollTo');
    const wrapper = await mountTab();

    await wrapper.get('[data-testid="form-step-next"]').trigger('click');

    expect(scrolled).toHaveBeenCalledWith({ top: 0 });
    scrolled.mockRestore();
  });
});

describe('the step is in the address', () => {
  it.each([
    ['essentials', 'Essential questions'],
    ['questions', 'Your questions'],
    ['preview', 'Preview'],
    ['review', 'Review setup'],
  ])('opens ?step=%s on its step', async (id, label) => {
    const wrapper = await mountTab({}, `/markets/market-1/form?step=${id}`);

    expect(currentStep(wrapper)).toContain(label);
  });

  it('opens where it always did when the address names no step, or one it does not have', async () => {
    for (const at of ['/markets/market-1/form', '/markets/market-1/form?step=everything']) {
      expect(currentStep(await mountTab({}, at))).toContain('Essential questions');
      expect(currentStep(await mountTab({ applicationFormLockReason: 'Locked.' }, at))).toContain(
        'Review setup',
      );
    }
  });

  it("opens a Google Form market's ?step=preview where it always did: it has no preview", async () => {
    const wrapper = await mountTab(
      { intakeMode: 'csv' } as Partial<Market>,
      '/markets/market-1/form?step=preview',
    );

    expect(currentStep(wrapper)).toContain('Essential questions');
    expect(shown(wrapper, 'stub-preview')).toBe(false);
  });

  it('opens ?step=review on a Google Form market', async () => {
    const wrapper = await mountTab(
      { intakeMode: 'csv' } as Partial<Market>,
      '/markets/market-1/form?step=review',
    );

    expect(currentStep(wrapper)).toContain('Review setup');
  });

  it('replaces the address as the header, Next and Back choose a step', async () => {
    const wrapper = await mountTab();
    const replaced = vi.spyOn(router, 'replace');
    const pushed = vi.spyOn(router, 'push');

    await wrapper.get('[data-testid="form-step-review"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/markets/market-1/form?step=review');

    await wrapper.get('[data-testid="form-step-back"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/markets/market-1/form?step=preview');

    await wrapper.get('[data-testid="form-step-next"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/markets/market-1/form?step=review');
    expect(replaced).toHaveBeenCalledTimes(3);
    expect(pushed).not.toHaveBeenCalled();
  });

  it('keeps the rest of the query as it names the step', async () => {
    const wrapper = await mountTab({}, '/markets/market-1/form?from=rail');

    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.query).toEqual({ from: 'rail', step: 'questions' });
  });

  it('moves to the step a link names while the tab is open', async () => {
    const wrapper = await mountTab({}, '/markets/market-1/form?step=questions');

    await router.push('/markets/market-1/form?step=review');
    await flushPromises();

    expect(currentStep(wrapper)).toContain('Review setup');
    expect(shown(wrapper, 'stub-highlights')).toBe(true);
  });

  it('stays on its step when a link names none, or one it does not have', async () => {
    const wrapper = await mountTab({}, '/markets/market-1/form?step=questions');

    for (const at of ['/markets/market-1/form?step=nowhere', '/markets/market-1/form']) {
      await router.push(at);
      await flushPromises();

      expect(currentStep(wrapper)).toContain('Your questions');
    }
  });
});

describe('questions not yet saved', () => {
  const ADDED = { ...FORM.fields[0], key: 'booth_theme', label: 'Booth theme', order: 1 };
  const withAdded: ApplicationForm = { fields: [FORM.fields[0], ADDED] };
  const lastUnsaved = (wrapper: VueWrapper) => wrapper.emitted<[boolean]>('unsaved')?.at(-1)?.[0];

  async function addAQuestion(wrapper: VueWrapper) {
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    wrapper.getComponent(FormBuilder).vm.$emit('update:applicationForm', withAdded);
    await flushPromises();
  }

  beforeEach(() => {
    api.put.mockReset();
  });

  it('are none on opening, nor on the questions step before an edit', async () => {
    const wrapper = await mountTab();
    expect(lastUnsaved(wrapper)).toBe(false);

    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    await flushPromises();
    expect(lastUnsaved(wrapper)).toBe(false);
  });

  it('are some after an edit, and none once it is put back as it was', async () => {
    const wrapper = await mountTab();
    await addAQuestion(wrapper);
    expect(lastUnsaved(wrapper)).toBe(true);

    wrapper.getComponent(FormBuilder).vm.$emit('update:applicationForm', FORM);
    await flushPromises();
    expect(lastUnsaved(wrapper)).toBe(false);
  });

  it('are none once Save form has stored them', async () => {
    api.put.mockResolvedValue({ data: { application_form: withAdded, formRevision: 4 } });
    const wrapper = await mountTab();
    await addAQuestion(wrapper);

    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();

    expect(api.put).toHaveBeenCalledWith('/markets/market-1/application-form', {
      ...withAdded,
      formRevision: 3,
    });
    expect(lastUnsaved(wrapper)).toBe(false);
  });

  it('never ride on "Ask this", which sends the stored questions with its choice', async () => {
    const stored = { ...FORM, unaskedEssentials: ['essential_section_ranking'] };
    api.put.mockResolvedValue({ data: { application_form: stored, formRevision: 4 } });
    const wrapper = await mountTab();
    await addAQuestion(wrapper);

    await wrapper.get('[data-testid="form-step-essentials"]').trigger('click');
    wrapper
      .getComponent(EssentialFieldsPanel)
      .vm.$emit('toggleUnasked', 'essential_section_ranking', true);
    await flushPromises();

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith('/markets/market-1/application-form', {
      ...stored,
      formRevision: 3,
    });
    expect(lastUnsaved(wrapper)).toBe(true);
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    expect(wrapper.get('[data-testid="stub-builder"]').text()).toBe('Business,Booth theme');

    api.put.mockResolvedValue({
      data: { application_form: { ...withAdded, ...stored }, formRevision: 5 },
    });
    await wrapper.get('[data-testid="form-builder-save-button"]').trigger('click');
    await flushPromises();
    expect(api.put).toHaveBeenLastCalledWith('/markets/market-1/application-form', {
      ...withAdded,
      unaskedEssentials: ['essential_section_ranking'],
      formRevision: 4,
    });
    expect(lastUnsaved(wrapper)).toBe(false);
  });
});

describe('leaving the tab with questions not yet saved', () => {
  let reported: boolean[] = [];
  async function mountRouted(): Promise<VueWrapper> {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/markets/:marketId/:page',
          component: defineComponent({
            setup: () => () =>
              router.currentRoute.value.params.page === 'form'
                ? h(MarketFormTab, {
                    market: {
                      id: 'market-1',
                      name: 'Riverside',
                      intakeMode: 'form',
                      applicationForm: FORM,
                      applicationFormLockReason: null,
                      readOnlyReason: null,
                      actionRefusals: answersRefusing(),
                    } as unknown as Market,
                    setupObject: SETUP,
                    onUnsaved: (now: boolean) => reported.push(now),
                  })
                : h('div', { 'data-testid': 'plan' }),
          }),
        },
      ],
    });
    await router.push('/markets/market-1/form');
    await router.isReady();
    const wrapper = mount(
      defineComponent({ render: () => [h(RouterView), h(UnsavedWorkDialog)] }),
      {
        global: {
          plugins: [router],
          stubs: {
            FormBuilder: stub('stub-builder'),
            FormPreview: stub('stub-preview'),
            EssentialFieldsPanel: { template: '<div data-testid="stub-essentials" />' },
            ReviewHighlights: { template: '<div data-testid="stub-highlights" />' },
          },
        },
        attachTo: document.body,
      },
    );
    await flushPromises();
    return wrapper;
  }

  const asking = () => document.querySelector('[data-testid="unsaved-work-window"]') !== null;

  beforeEach(() => {
    reported = [];
  });

  it("asks before another tab drops them, in the form's words, and never between its steps", async () => {
    const wrapper = await mountRouted();
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    wrapper.getComponent(FormBuilder).vm.$emit('update:applicationForm', {
      fields: [{ ...FORM.fields[0], label: 'Stall name' }],
    });
    await flushPromises();

    for (const id of ['preview', 'review', 'essentials', 'questions']) {
      await wrapper.get(`[data-testid="form-step-${id}"]`).trigger('click');
      await flushPromises();
    }
    expect(asking()).toBe(false);
    expect(router.currentRoute.value.fullPath).toBe('/markets/market-1/form?step=questions');

    const moved = router.push('/markets/market-1/setup');
    await flushPromises();
    expect(asking()).toBe(true);
    expect(
      document.querySelector('[data-testid="unsaved-work-sentence"]')!.textContent?.trim(),
    ).toBe("Your changes to the form's questions are not saved. Leaving drops them.");

    document.querySelector<HTMLElement>('[data-testid="unsaved-work-cancel-button"]')!.click();
    await moved;
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/markets/market-1/form');
    expect(wrapper.get('[data-testid="stub-builder"]').text()).toBe('Stall name');
    wrapper.unmount();
  });

  it('goes on Leave, and reports nothing unsaved as it goes', async () => {
    const wrapper = await mountRouted();
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    wrapper.getComponent(FormBuilder).vm.$emit('update:applicationForm', {
      fields: [{ ...FORM.fields[0], label: 'Stall name' }],
    });
    await flushPromises();
    expect(reported.at(-1)).toBe(true);

    const moved = router.push('/markets/market-1/setup');
    await flushPromises();
    document.querySelector<HTMLElement>('[data-testid="unsaved-work-submit-button"]')!.click();
    await moved;
    await flushPromises();

    expect(wrapper.find('[data-testid="plan"]').exists()).toBe(true);
    expect(reported.at(-1)).toBe(false);
    wrapper.unmount();
  });

  it('leaves without asking when nothing is unsaved', async () => {
    const wrapper = await mountRouted();
    await wrapper.get('[data-testid="form-step-questions"]').trigger('click');
    await router.push('/markets/market-1/setup');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(wrapper.find('[data-testid="plan"]').exists()).toBe(true);
    wrapper.unmount();
  });
});
