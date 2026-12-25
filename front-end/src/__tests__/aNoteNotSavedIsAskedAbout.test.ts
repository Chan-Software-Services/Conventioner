import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router';

import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import ApplicationsAll from '@/components/application/ApplicationsAll.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import AttendanceStatusView from '@/views/AttendanceStatusView.vue';
import UnsavedWorkDialog from '@/components/UnsavedWorkDialog.vue';
import {
  ApplicationStatus,
  MarketPhase,
  type Application,
  type Market,
} from '@/assets/types/datatypes';
import { calendarToday } from '@/utils/marketGuide';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { MarketAction } from '@/utils/marketActions';
import { leaveQuestion } from '@/utils/useUnsavedWork';
import { reviewView } from '@/utils/reviewQueue';
import { answersRefusing } from './support/servedAnswers';
import { servedReview } from './support/servedReview';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});
vi.mock('@/utils/openMarket', () => ({
  useOpenMarket: () => ({ market, status: ref('loaded'), refresh: vi.fn() }),
}));

const ME = 'alex@market.test';
const NADIA_EMAIL = 'nadia@ember.test';
const OMAR_EMAIL = 'omar@kiln.test';
const KEPT = 'Met at the spring fair';
const TYPED = 'Call back about power';
const THEIRS = 'Needs a table by the door';
const DROPS = 'Going on without saving drops the words you typed.';
const GONE = 'This vendor is no longer on this page. These are the words you typed:';
const NOTES_READ = '/markets/m1/vendor-notes';
const reviewWrite = (id: string) => `/markets/m1/applications/${id}/review`;
const NOTE_CHANGED = {
  isAxiosError: true,
  response: {
    status: 409,
    data: {
      error: 'This note changed while you were writing, so yours was not saved.',
      code: 'note_changed',
    },
  },
};
const NOT_ALLOWED = {
  isAxiosError: true,
  response: { status: 403, data: { error: 'You may not write vendor notes on this market.' } },
};
const OFFLINE = { isAxiosError: true, response: undefined };

const applicationOf = (id: string, email: string, name: string) =>
  ({
    id,
    marketId: 'm1',
    applicantEmail: email,
    status: ApplicationStatus.Open,
    ...servedReview('open'),
    formData: { essential_preferred_name: name },
    submittedAt: '2026-09-15T14:20:18+00:00',
    updatedAt: '2026-09-15T14:20:18+00:00',
    verdictAt: null,
  }) as unknown as Application;

const NADIA = applicationOf('nadia', NADIA_EMAIL, 'Ember Ceramics');
const OMAR = applicationOf('omar', OMAR_EMAIL, 'Kiln Works');

const marketRefusing = (...refused: MarketAction[]) =>
  ({
    id: 'm1',
    phase: 'applications',
    roles: {},
    applicationForm: { fields: [] },
    reviewHighlights: [],
    peopleOnMarket: [ME],
    actionRefusals: answersRefusing(...refused),
  }) as unknown as Market;

interface Stored {
  note: string;
  noteEditedBy: string;
}

let stored: Record<string, Stored> = {};
let queue: Application[] = [];
let notesRead: () => Promise<unknown>;
const serveNotes = () =>
  Promise.resolve({
    data: {
      notes: Object.fromEntries(
        Object.entries(stored).map(([email, entry]) => [
          email,
          {
            request: '',
            ...entry,
            noteEditedAt: '2026-09-16T10:00:00+00:00',
            fromSheet: null,
            requestHandledAt: null,
            requestHandledBy: null,
          },
        ]),
      ),
    },
  });

const page = () => new DOMWrapper(document.body);
const byId = (id: string) => page().find(`[data-testid="${id}"]`);
const pressable = (id: string) => byId(id).element as HTMLButtonElement;
const noteWrites = () => api.put.mock.calls.filter(([url]) => String(url).startsWith(NOTES_READ));
const verdictWrites = () => api.put.mock.calls.filter(([url]) => String(url).endsWith('/review'));
const asking = () => byId('unsaved-work-window').exists();
const sentence = () => byId('unsaved-work-sentence').text();
const card = () => byId('app-monitor-email').text();
const box = () => byId('app-monitor-notes-note-input').element as HTMLTextAreaElement;
const followUpsTick = () => byId('app-monitor-include-follow-ups').element as HTMLInputElement;

let mounted: VueWrapper | null = null;
let router: Router;
const market = ref<Market>();
const dealt = ref(0);
const monitor = ref<InstanceType<typeof ApplicationMonitor>>();

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.setItem('user', JSON.stringify(ME));
  market.value = marketRefusing();
  dealt.value = 0;
  stored = { [NADIA_EMAIL]: { note: KEPT, noteEditedBy: ME } };
  queue = [NADIA, OMAR];
  notesRead = serveNotes;
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ data: {} });
  api.get.mockImplementation((url: string) => {
    if (url === NOTES_READ) return notesRead();
    if (url === '/markets/m1/applications')
      return Promise.resolve({ data: { applications: queue.map((one) => ({ ...one })) } });
    return Promise.resolve({ data: {} });
  });
  api.post.mockImplementation(
    (url: string, body?: { after?: string | null; includeFollowUps?: boolean }) => {
      if (!url.endsWith('/review/next')) return Promise.resolve({ data: {} });
      const waiting = queue.filter(
        (one) =>
          one.review.state === 'open' ||
          (body?.includeFollowUps && one.review.state === 'follow_up'),
      );
      const next =
        waiting[(waiting.findIndex((one) => one.id === body?.after) + 1) % waiting.length];
      return Promise.resolve({ data: { application: next ? { ...next } : null } });
    },
  );
  api.put.mockImplementation((url: string, body: { note?: string; status?: string }) => {
    if (url.startsWith(NOTES_READ)) {
      stored[decodeURIComponent(url.split('/').at(-1)!)] = {
        note: body.note!.trim(),
        noteEditedBy: ME,
      };
      return Promise.resolve({ data: {} });
    }
    const app = queue.find((one) => url === reviewWrite(one.id))!;
    const state = body.status === ApplicationStatus.ReviewerApproved ? 'approved' : 'rejected';
    const written = { ...app, status: body.status, ...servedReview(state) } as Application;
    queue = queue.map((one) => (one.id === app.id ? written : one));
    return Promise.resolve({ data: { application: written, undoSeconds: 30 } });
  });
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  leaveQuestion.value?.answer(false);
  localStorage.removeItem('user');
  vi.useRealTimers();
});

async function oneByOne() {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/review',
        component: defineComponent({
          setup() {
            return () =>
              reviewView(router.currentRoute.value.query) === 'one'
                ? h(ApplicationMonitor, {
                    ref: monitor,
                    market: market.value!,
                    visible: true,
                    dealt: dealt.value,
                  })
                : h('div', { 'data-testid': 'the-all-view' });
          },
        }),
      },
      { path: '/elsewhere', component: { render: () => h('div') } },
    ],
  });
  await router.push('/review?view=one');
  await router.isReady();
  mounted = mount(defineComponent({ render: () => [h(RouterView), h(UnsavedWorkDialog)] }), {
    global: { plugins: [router] },
    attachTo: document.body,
  });
  await flushPromises();
}

async function type(words: string) {
  await byId('app-monitor-notes-note-input').setValue(words);
}

async function click(testid: string) {
  await byId(testid).trigger('click');
  await flushPromises();
}

async function pressKey(key: string) {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true }),
  );
  await flushPromises();
}

const stay = () => click('unsaved-work-cancel-button');
const dropIt = () => click('unsaved-work-drop-button');

async function saveIt() {
  await page().get('[data-testid="unsaved-work-window"] form').trigger('submit');
  await flushPromises();
}

async function decidedElsewhere(id: string) {
  queue = queue.map((one) =>
    one.id === id
      ? ({
          ...one,
          status: ApplicationStatus.ReviewerApproved,
          ...servedReview('approved'),
        } as Application)
      : one,
  );
  await monitor.value!.refresh();
  await flushPromises();
}

async function approvedFirst() {
  await click('app-monitor-approve-button');
  expect(card()).toBe(OMAR_EMAIL);
}

const ACTS = [
  { act: '"Next"', run: () => click('app-monitor-next-button'), verdicts: 0 },
  { act: '"Approve"', run: () => click('app-monitor-approve-button'), verdicts: 1 },
  { act: '"Reject"', run: () => click('app-monitor-reject-button'), verdicts: 1 },
  { act: 'the N key', run: () => pressKey('n'), verdicts: 0 },
  { act: 'the A key', run: () => pressKey('a'), verdicts: 1 },
  { act: 'the R key', run: () => pressKey('r'), verdicts: 1 },
];

const undoes = () => api.post.mock.calls.filter(([url]) => String(url).includes('undo'));

describe('words not saved on a card of One by one', () => {
  it.each(ACTS)('are asked about before $act, which does nothing on "Stay"', async ({ run }) => {
    await oneByOne();
    await type(TYPED);

    await run();

    expect(asking()).toBe(true);
    expect(byId('unsaved-work-window').find('h2').text()).toBe(
      'Your note on Ember Ceramics is not saved',
    );
    expect(sentence()).toBe(DROPS);
    expect(byId('unsaved-work-words').exists()).toBe(false);
    expect(card()).toBe(NADIA_EMAIL);
    expect(verdictWrites()).toEqual([]);

    await stay();

    expect(asking()).toBe(false);
    expect(card()).toBe(NADIA_EMAIL);
    expect(box().value).toBe(TYPED);
    expect(verdictWrites()).toEqual([]);
    expect(noteWrites()).toEqual([]);
  });

  it.each(ACTS)(
    'are saved by "Save it", and $act is carried out once',
    async ({ run, verdicts }) => {
      await oneByOne();
      await type(TYPED);
      await run();

      await saveIt();

      expect(asking()).toBe(false);
      expect(noteWrites()).toHaveLength(1);
      expect(card()).toBe(OMAR_EMAIL);
      expect(verdictWrites()).toHaveLength(verdicts);
      expect(stored[NADIA_EMAIL].note).toBe(TYPED);
    },
  );

  it('are gone from the card when it is back after "Drop it"', async () => {
    await oneByOne();
    await type(TYPED);
    await click('app-monitor-next-button');

    await dropIt();

    expect(card()).toBe(OMAR_EMAIL);
    await click('app-monitor-next-button');
    expect(card()).toBe(NADIA_EMAIL);
    expect(box().value).toBe(KEPT);
    expect(noteWrites()).toEqual([]);
  });

  it('ask nothing when there are none, and the act runs in the same tick', async () => {
    await oneByOne();
    await type(KEPT);

    byId('app-monitor-approve-button').element.dispatchEvent(new MouseEvent('click'));

    expect(leaveQuestion.value).toBeNull();
    expect(verdictWrites()).toHaveLength(1);
    await flushPromises();
  });

  it('keep every card key from acting while the question is open', async () => {
    await oneByOne();
    await type(TYPED);
    await click('app-monitor-next-button');

    for (const key of ['a', 'r', 'n', 's', 'z']) await pressKey(key);

    expect(card()).toBe(NADIA_EMAIL);
    expect(verdictWrites()).toEqual([]);
    expect(byId('follow-up-window').exists()).toBe(false);
  });

  it('are asked about before Undo', async () => {
    await oneByOne();
    await approvedFirst();
    await type(TYPED);

    await click('app-monitor-undo-button');

    expect(byId('unsaved-work-window').find('h2').text()).toBe(
      'Your note on Kiln Works is not saved',
    );
    await stay();
    await pressKey('z');
    expect(asking()).toBe(true);
    await stay();
    expect(card()).toBe(OMAR_EMAIL);
    expect(undoes()).toEqual([]);

    await click('app-monitor-undo-button');
    await saveIt();
    expect(undoes()).toHaveLength(1);
    expect(noteWrites()).toHaveLength(1);
  });

  it('ask nothing for the N key where "Next" is disabled, and keep the words', async () => {
    queue = [NADIA];
    await oneByOne();
    await type(TYPED);
    expect(pressable('app-monitor-next-button').disabled).toBe(true);

    await pressKey('n');

    expect(asking()).toBe(false);
    expect(box().value).toBe(TYPED);
  });

  it('are shown in the question while the notes block is shut over them', async () => {
    await oneByOne();
    await type(TYPED);
    const block = byId('app-monitor-notes');
    (block.element as HTMLDetailsElement).open = false;
    await block.trigger('toggle');

    await click('app-monitor-next-button');
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    await stay();

    (block.element as HTMLDetailsElement).open = true;
    await block.trigger('toggle');
    await click('app-monitor-next-button');
    expect(byId('unsaved-work-words').exists()).toBe(false);
  });

  it('are asked about before the All view, which "Stay" keeps away', async () => {
    await oneByOne();
    await type(TYPED);

    const moved = router.push('/review');
    await flushPromises();
    expect(asking()).toBe(true);
    await stay();
    await moved;

    expect(router.currentRoute.value.fullPath).toBe('/review?view=one');
    expect(box().value).toBe(TYPED);

    const again = router.push('/review');
    await flushPromises();
    await saveIt();
    await again;
    await flushPromises();
    expect(byId('the-all-view').exists()).toBe(true);
    expect(stored[NADIA_EMAIL]!.note).toBe(TYPED);
  });

  it('are asked about before the follow-ups are unticked over a follow-up, left ticked on "Stay"', async () => {
    queue = [
      {
        ...NADIA,
        status: ApplicationStatus.NeedsFollowUp,
        ...servedReview('follow_up'),
      } as Application,
    ];
    await oneByOne();
    await byId('app-monitor-include-follow-ups').setValue(true);
    await flushPromises();
    await type(TYPED);

    await byId('app-monitor-include-follow-ups').setValue(false);
    await flushPromises();

    expect(asking()).toBe(true);
    await stay();
    expect(followUpsTick().checked).toBe(true);
    expect(card()).toBe(NADIA_EMAIL);

    await byId('app-monitor-include-follow-ups').setValue(false);
    await flushPromises();
    await dropIt();
    expect(followUpsTick().checked).toBe(false);
    expect(byId('app-monitor-card').exists()).toBe(false);
  });

  it('are saved by "Save it", and the follow-ups are then unticked', async () => {
    queue = [
      {
        ...NADIA,
        status: ApplicationStatus.NeedsFollowUp,
        ...servedReview('follow_up'),
      } as Application,
    ];
    await oneByOne();
    await byId('app-monitor-include-follow-ups').setValue(true);
    await flushPromises();
    await type(TYPED);
    await byId('app-monitor-include-follow-ups').setValue(false);
    await flushPromises();

    await saveIt();

    expect(noteWrites()).toHaveLength(1);
    expect(followUpsTick().checked).toBe(false);
  });

  it('are asked about before the refused card’s own row changes its verdict', async () => {
    await oneByOne();
    await type(TYPED);
    await decidedElsewhere('nadia');
    await click('app-monitor-decided-open');
    const rejectInstead = byId('app-monitor-decided-reject-button').element as HTMLButtonElement;
    rejectInstead.focus();

    await click('app-monitor-decided-reject-button');

    expect(asking()).toBe(true);
    await stay();
    expect(document.activeElement).toBe(rejectInstead);
    expect(verdictWrites()).toEqual([]);

    await click('app-monitor-decided-reject-button');
    await saveIt();
    expect(noteWrites()).toHaveLength(1);
    expect(verdictWrites()).toHaveLength(1);
  });

  it('keep a card decided elsewhere up over Refresh, and "Back to the queue" asks', async () => {
    await oneByOne();
    await type(TYPED);

    await decidedElsewhere('nadia');

    expect(card()).toBe(NADIA_EMAIL);
    expect(byId('app-monitor-changed').text()).toContain(
      'This application changed since you opened it.',
    );
    expect(box().value).toBe(TYPED);
    expect(asking()).toBe(false);

    await click('app-monitor-next-button');
    expect(asking()).toBe(true);
    await stay();
    expect(card()).toBe(NADIA_EMAIL);
    expect(box().value).toBe(TYPED);

    await click('app-monitor-next-button');
    await saveIt();
    expect(card()).toBe(OMAR_EMAIL);
    expect(noteWrites()).toHaveLength(1);
    expect(byId('app-monitor-changed').exists()).toBe(false);
  });

  it('keep the card and say nothing over a change of reviewers', async () => {
    await oneByOne();
    await type(TYPED);

    dealt.value += 1;
    await flushPromises();

    expect(card()).toBe(NADIA_EMAIL);
    expect(byId('app-monitor-changed').exists()).toBe(false);
    expect(box().value).toBe(TYPED);
    expect(asking()).toBe(false);
  });

  it('offer no "Save it" while a newer note stands, and say to stay and choose', async () => {
    await oneByOne();
    await type(TYPED);
    stored[NADIA_EMAIL] = { note: THEIRS, noteEditedBy: 'sam@market.test' };
    api.put.mockRejectedValueOnce(NOTE_CHANGED);
    await click('app-monitor-notes-note-save');

    await click('app-monitor-next-button');

    expect(sentence()).toBe(
      'sam@market.test changed this note while you were writing. Stay to choose which words to keep.',
    );
    expect(byId('unsaved-work-submit-button').exists()).toBe(false);
    expect(byId('unsaved-work-drop-button').exists()).toBe(true);
  });

  it('wait for a save that is out: landed, the act goes on with no question', async () => {
    await oneByOne();
    await type(TYPED);
    let land!: (answer: unknown) => void;
    api.put.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    await click('app-monitor-notes-note-save');

    await click('app-monitor-next-button');

    expect(asking()).toBe(false);
    expect(card()).toBe(NADIA_EMAIL);
    for (const testid of ['approve', 'reject', 'next', 'follow-up']) {
      expect(pressable(`app-monitor-${testid}-button`).disabled).toBe(true);
    }
    await pressKey('a');
    await pressKey('n');
    land({ data: {} });
    await flushPromises();

    expect(asking()).toBe(false);
    expect(card()).toBe(OMAR_EMAIL);
    expect(verdictWrites()).toEqual([]);
  });

  it('wait for a save that is out: refused, the question is asked', async () => {
    await oneByOne();
    await type(TYPED);
    let fail!: (fault: unknown) => void;
    api.put.mockImplementationOnce(() => new Promise((_land, reject) => (fail = reject)));
    await click('app-monitor-notes-note-save');
    await click('app-monitor-next-button');

    fail(OFFLINE);
    await flushPromises();

    expect(asking()).toBe(true);
    expect(card()).toBe(NADIA_EMAIL);
    for (const testid of ['approve', 'reject', 'next']) {
      expect(pressable(`app-monitor-${testid}-button`).disabled).toBe(false);
    }
  });

  it('ask when a save that is awaited hangs past its timeout', async () => {
    vi.useFakeTimers();
    await oneByOne();
    await type(TYPED);
    api.put.mockImplementationOnce(
      (_url: string, _body: unknown, config: { timeout: number }) =>
        new Promise((_land, reject) => setTimeout(() => reject(OFFLINE), config.timeout)),
    );
    await click('app-monitor-notes-note-save');
    await click('app-monitor-next-button');
    expect(asking()).toBe(false);

    await vi.advanceTimersByTimeAsync(15_000);
    await flushPromises();

    expect(asking()).toBe(true);
    expect(box().value).toBe(TYPED);
  });

  it('hold no move on a re-read that hangs after a save that landed', async () => {
    await oneByOne();
    await type(TYPED);
    notesRead = () => new Promise<never>(() => {});
    await click('app-monitor-notes-note-save');

    await click('app-monitor-next-button');

    expect(asking()).toBe(false);
    expect(card()).toBe(OMAR_EMAIL);
  });

  it('stay with the question when "Save it" fails, with the sentence, and nothing moves', async () => {
    await oneByOne();
    await type(TYPED);
    await click('app-monitor-next-button');
    api.put.mockRejectedValueOnce(OFFLINE);

    await saveIt();

    expect(asking()).toBe(true);
    expect(byId('unsaved-work-error').text()).not.toBe('');
    expect(card()).toBe(NADIA_EMAIL);
  });

  it('are still asked about once the right to write them is gone, refusing "Save it"', async () => {
    await oneByOne();
    await type(TYPED);
    market.value = marketRefusing(MarketAction.WriteVendorNotes);
    await flushPromises();
    api.put.mockRejectedValueOnce(NOT_ALLOWED);

    await click('app-monitor-next-button');
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    await saveIt();

    expect(byId('unsaved-work-error').text()).toContain('You may not write vendor notes');
    expect(card()).toBe(NADIA_EMAIL);
    await dropIt();
    expect(card()).toBe(OMAR_EMAIL);
  });

  it('typed while a hand-out is out are there when the card is back, and asked about on leaving', async () => {
    await oneByOne();
    let hand!: (answer: unknown) => void;
    api.post.mockImplementationOnce(() => new Promise((resolve) => (hand = resolve)));
    await click('app-monitor-next-button');
    await type(TYPED);

    hand({ data: { application: { ...OMAR } } });
    await flushPromises();
    expect(card()).toBe(OMAR_EMAIL);
    expect(asking()).toBe(false);

    const moved = router.push('/elsewhere');
    await flushPromises();
    expect(byId('unsaved-work-window').find('h2').text()).toBe(
      'Your note on Ember Ceramics is not saved',
    );
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    await stay();
    await moved;

    await click('app-monitor-next-button');
    expect(card()).toBe(NADIA_EMAIL);
    expect(box().value).toBe(TYPED);
  });

  it('typed in the follow-up dialog and cancelled are asked about by "Next"', async () => {
    await oneByOne();
    await click('app-monitor-follow-up-button');
    await byId('follow-up-note').setValue(TYPED);
    await click('follow-up-cancel-button');

    await click('app-monitor-next-button');

    expect(asking()).toBe(true);
  });

  it('are shown in the question when the application has left the list', async () => {
    await oneByOne();
    await type(TYPED);
    queue = [OMAR];
    await monitor.value!.refresh();
    await flushPromises();
    expect(card()).toBe(OMAR_EMAIL);
    expect(asking()).toBe(false);

    const moved = router.push('/elsewhere');
    await flushPromises();

    expect(byId('unsaved-work-window').find('h2').text()).toBe(
      `Your note on ${NADIA_EMAIL} is not saved`,
    );
    expect(sentence()).toBe(GONE);
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    await saveIt();
    await moved;
    expect(stored[NADIA_EMAIL].note).toBe(TYPED);
    expect(router.currentRoute.value.path).toBe('/elsewhere');
  });

  it('offer no "Save it" for a vendor gone from the list once a newer note stands', async () => {
    await oneByOne();
    await type(TYPED);
    stored[NADIA_EMAIL] = { note: THEIRS, noteEditedBy: 'sam@market.test' };
    api.put.mockRejectedValueOnce(NOTE_CHANGED);
    await click('app-monitor-notes-note-save');
    queue = [OMAR];
    await monitor.value!.refresh();
    await flushPromises();

    const moved = router.push('/elsewhere');
    await flushPromises();
    if (card() === NADIA_EMAIL) throw new Error('the card stayed up');

    expect(sentence()).toBe(GONE);
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    expect(byId('unsaved-work-submit-button').exists()).toBe(false);
    await stay();
    await moved;
  });

  it('show the words and the newer note’s warning for a card a hand-out replaced', async () => {
    await oneByOne();
    let hand!: (answer: unknown) => void;
    api.post.mockImplementationOnce(() => new Promise((resolve) => (hand = resolve)));
    await click('app-monitor-next-button');
    await type(TYPED);
    stored[NADIA_EMAIL] = { note: THEIRS, noteEditedBy: 'sam@market.test' };
    api.put.mockRejectedValueOnce(NOTE_CHANGED);
    await click('app-monitor-notes-note-save');
    hand({ data: { application: { ...OMAR } } });
    await flushPromises();

    const moved = router.push('/elsewhere');
    await flushPromises();

    expect(sentence()).toContain('Stay to choose which words to keep.');
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
    expect(byId('unsaved-work-submit-button').exists()).toBe(false);
    await stay();
    await moved;
  });

  it('are asked by the browser on a reload, and nothing is when there are none', async () => {
    await oneByOne();
    const reload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(reload()).toBe(false);

    await type(TYPED);

    expect(reload()).toBe(true);
  });
});

const OTHER_WORDS = 'Asked for a corner';
const TITLE = (name: string) => `Your note on ${name} is not saved`;
const title = () => byId('unsaved-work-window').find('h2').text();
const drawerBox = () => byId('vendors-detail-notes-note-input').element as HTMLTextAreaElement;
const drawerOpen = () => byId('vendors-detail-close').exists();
const path = () => router.currentRoute.value.fullPath;

async function visit(start: string, at: string, component: ReturnType<typeof defineComponent>) {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: at, component },
      { path: '/elsewhere', component: { render: () => h('div') } },
    ],
  });
  await router.push(start);
  await router.isReady();
  mounted = mount(defineComponent({ render: () => [h(RouterView), h(UnsavedWorkDialog)] }), {
    global: {
      plugins: [router],
      stubs: {
        MarketFrame: { template: '<div><slot /></div>' },
        DoorCodeScreen: true,
        ExportVendorsDialog: true,
        ListFreshness: true,
      },
    },
    attachTo: document.body,
  });
  await flushPromises();
}

async function go(to: string) {
  const moved = router.push(to);
  await flushPromises();
  return { moved };
}

const DrawerPage = defineComponent({
  setup() {
    const drawer = useVendorDrawer();
    const details = useVendorDetails(ref(''), ref(null));
    return () =>
      h(VendorDrawer, {
        market: market.value!,
        details,
        email: drawer.email.value,
        tab: drawer.tab.value,
        onClose: drawer.close,
      });
  },
});

const onNadia = `/vendors?vendor=${NADIA_EMAIL}`;
const inDrawer = () => visit(onNadia, '/vendors', DrawerPage);
const typeInDrawer = (words: string) => byId('vendors-detail-notes-note-input').setValue(words);

const DRAWER_EXITS = [
  { exit: 'its close', run: () => click('vendors-detail-close') },
  { exit: 'the scrim', run: () => click('vendors-detail-overlay') },
  {
    exit: 'Escape',
    run: async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
    },
  },
  {
    exit: 'a move back to the page under it',
    run: async () => void (await go('/vendors')),
  },
  {
    exit: 'a vendor named in History',
    run: async () => void (await go(`/vendors?vendor=${OMAR_EMAIL}&vendorTab=history`)),
  },
];

describe('words not saved in the vendor drawer', () => {
  it.each(DRAWER_EXITS)('are asked about on $exit', async ({ run }) => {
    await inDrawer();
    await typeInDrawer(TYPED);

    await run();

    expect(title()).toBe(TITLE(NADIA_EMAIL));
    expect(sentence()).toBe(DROPS);
    expect(byId('unsaved-work-words').exists()).toBe(false);
    await stay();
    expect(path()).toBe(onNadia);
    expect(drawerBox().value).toBe(TYPED);

    await run();
    await dropIt();

    expect(path()).not.toBe(onNadia);
    expect(noteWrites()).toEqual([]);
    await go(onNadia);
    expect(asking()).toBe(false);
    expect(drawerBox().value).toBe(KEPT);
  });

  it('are stored by "Save it", and the drawer closes', async () => {
    await inDrawer();
    await typeInDrawer(TYPED);
    await click('vendors-detail-close');

    await saveIt();

    expect(drawerOpen()).toBe(false);
    expect(stored[NADIA_EMAIL]!.note).toBe(TYPED);
  });

  it('are not asked about on a tab of the drawer', async () => {
    await inDrawer();
    await typeInDrawer(TYPED);

    await go(`${onNadia}&vendorTab=assignments`);

    expect(asking()).toBe(false);
    expect(path()).toBe(`${onNadia}&vendorTab=assignments`);
    expect(drawerBox().value).toBe(TYPED);
  });

  it('change nothing on the next market when their save answers late', async () => {
    await inDrawer();
    await typeInDrawer(TYPED);
    let fail!: (fault: unknown) => void;
    api.put.mockImplementationOnce(() => new Promise((_land, reject) => (fail = reject)));
    await click('vendors-detail-notes-note-save');

    market.value = { ...marketRefusing(), id: 'm2' };
    await flushPromises();
    fail(OFFLINE);
    await flushPromises();

    expect(byId('vendors-detail-notes').find('[role="alert"]').exists()).toBe(false);
    expect(drawerBox().value).toBe('');
    await click('vendors-detail-close');
    expect(asking()).toBe(false);
    expect(drawerOpen()).toBe(false);
  });

  it('include the words left in the follow-up dialog, asked about by its close', async () => {
    await visit(`/all?vendor=${NADIA_EMAIL}`, '/all', {
      setup: () => () => h(ApplicationsAll, { market: market.value! }),
    });
    await click('applications-all-follow-up');
    await byId('follow-up-note').setValue(OTHER_WORDS);
    await click('follow-up-cancel-button');
    expect(asking()).toBe(false);

    await click('vendors-detail-close');

    expect(title()).toBe(TITLE('Ember Ceramics'));
    await stay();
    expect(drawerBox().value).toBe(OTHER_WORDS);
  });
});

const rosterRow = (email: string, name: string, tableCode: string) => ({
  date: calendarToday(),
  vendorEmail: email,
  vendorName: name,
  tableCode,
  tableChoice: 'Full Table',
  section: 'Main Hall',
  location: 'Main Hall',
  state: 'expected',
  checkedInTableCode: null,
  checkedInAt: null,
  checkedInBy: null,
  checkedInVia: null,
});

const rowBox = (email: string) =>
  byId(`attendance-notes-${email}-note-input`).element as HTMLTextAreaElement;
const typeInRow = (email: string, words: string) =>
  byId(`attendance-notes-${email}-note-input`).setValue(words);

const LATER = '2099-01-01';

async function atTheDoor() {
  market.value = { ...marketRefusing(), phase: MarketPhase.MarketDays };
  stored[OMAR_EMAIL] = { note: KEPT, noteEditedBy: ME };
  const reads = api.get.getMockImplementation()!;
  api.get.mockImplementation((url: string) =>
    url === '/markets/m1/attendance'
      ? Promise.resolve({
          data: {
            dates: [calendarToday(), LATER],
            roster: [
              rosterRow(NADIA_EMAIL, 'Ember Ceramics', 'A1'),
              rosterRow(OMAR_EMAIL, 'Kiln Works', 'A2'),
            ],
          },
        })
      : reads(url),
  );
  await visit('/door/m1', '/door/:marketId', AttendanceStatusView);
}

describe('words not saved on Attendance', () => {
  it('in two rows are asked about in turn, and one "Stay" keeps both', async () => {
    await atTheDoor();
    await typeInRow(NADIA_EMAIL, TYPED);
    await typeInRow(OMAR_EMAIL, OTHER_WORDS);

    const { moved } = await go('/elsewhere');
    expect(title()).toBe(TITLE('Ember Ceramics'));
    await dropIt();
    expect(title()).toBe(TITLE('Kiln Works'));
    await stay();
    await moved;

    expect(path()).toBe('/door/m1');
    expect(rowBox(NADIA_EMAIL).value).toBe(TYPED);
    expect(rowBox(OMAR_EMAIL).value).toBe(OTHER_WORDS);

    await go('/elsewhere');
    await dropIt();
    await dropIt();

    expect(path()).toBe('/elsewhere');
    expect(noteWrites()).toEqual([]);
  });

  it('are kept without a question over a search, a filter, the date and the map, and shown once out of sight', async () => {
    await atTheDoor();
    await typeInRow(NADIA_EMAIL, TYPED);

    await byId('attendance-search').setValue('Kiln');
    for (const chip of page().findAll('[data-testid^="attendance-show-"]')) {
      await chip.trigger('click');
    }
    await byId('attendance-date-select').setValue(LATER);
    await flushPromises();
    await go('/door/m1?view=map');

    expect(asking()).toBe(false);
    await go('/elsewhere');
    expect(title()).toBe(TITLE('Ember Ceramics'));
    expect(byId('unsaved-work-words').text()).toBe(TYPED);
  });

  it('and other words for the same vendor in the drawer are each asked about', async () => {
    await atTheDoor();
    await typeInRow(NADIA_EMAIL, TYPED);
    await go(`/door/m1?vendor=${NADIA_EMAIL}`);
    expect(asking()).toBe(false);
    await typeInDrawer(OTHER_WORDS);

    const { moved } = await go('/elsewhere');
    await dropIt();
    expect(asking()).toBe(true);
    await stay();
    await moved;

    expect(drawerBox().value).toBe(OTHER_WORDS);
    expect(rowBox(NADIA_EMAIL).value).toBe(TYPED);

    await go('/elsewhere');
    await dropIt();
    await dropIt();

    expect(path()).toBe('/elsewhere');
  });
});
