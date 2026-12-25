import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import ApplicationsAll from '@/components/application/ApplicationsAll.vue';
import VendorNotes from '@/components/VendorNotes.vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { SERVER_FAULT_MESSAGE } from '@/utils/api';
import { MarketAction } from '@/utils/marketActions';
import { useVendorNotes } from '@/utils/vendorNotes';
import { answersRefusing } from './support/servedAnswers';
import { servedReview } from './support/servedReview';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>();
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useRoute: () => route,
  };
});
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const VENDOR = 'nadia@ember.test';
const KEPT = 'Met at the spring fair';
const TYPED = 'Call back about power';
const NOTES_READ = '/markets/m1/vendor-notes';
const NOTE_WRITE = `/markets/m1/vendor-notes/${encodeURIComponent(VENDOR)}`;
const WITHIN_15_SECONDS = { timeout: 15_000 };
const REVIEW_WRITE = '/markets/m1/applications/nadia/review';
const UNREAD_SENTENCE = SERVER_FAULT_MESSAGE;

const NADIA = {
  id: 'nadia',
  marketId: 'm1',
  applicantEmail: VENDOR,
  status: ApplicationStatus.Open,
  ...servedReview('open'),
  formData: { business_name: 'Ember Ceramics' },
  submittedAt: '2026-09-15T14:20:18+00:00',
  updatedAt: '2026-09-15T14:20:18+00:00',
  verdictAt: null,
} as unknown as Application;

const NEXT_VENDOR = 'omar@kiln.test';
const OMAR = { ...NADIA, id: 'omar', applicantEmail: NEXT_VENDOR } as Application;

const marketRefusing = (...refused: MarketAction[]) =>
  ({
    id: 'm1',
    phase: 'applications',
    roles: {},
    applicationForm: { fields: [] },
    reviewHighlights: [],
    peopleOnMarket: ['alex@market.test'],
    actionRefusals: answersRefusing(...refused),
  }) as unknown as Market;

const NOTE_WRITER = marketRefusing();
const NO_NOTE_WRITER = marketRefusing(MarketAction.WriteVendorNotes);

const servedNoting = (note: string) => () =>
  Promise.resolve({
    data: {
      notes: {
        [VENDOR]: {
          request: '',
          note,
          noteEditedBy: 'alex@market.test',
          noteEditedAt: '2026-09-16T10:00:00+00:00',
          fromSheet: null,
          requestHandledAt: null,
          requestHandledBy: null,
        },
      },
    },
  });
const servedNotes = servedNoting(KEPT);
const noNotes = () => Promise.resolve({ data: { notes: {} } });
const SERVER_FAULT = { isAxiosError: true, response: { status: 500, data: {} } };
const failedRead = () => Promise.reject(SERVER_FAULT);
const readStillOut = () => new Promise<never>(() => {});

let notesRead: () => Promise<unknown> = servedNotes;
let queue: Application[] = [NADIA];

function holdTheRead() {
  const held: { land: (answer: unknown) => void; fail: (fault: unknown) => void } = {
    land: () => {},
    fail: () => {},
  };
  notesRead = () => new Promise((land, fail) => Object.assign(held, { land, fail }));
  return held;
}

const page = () => new DOMWrapper(document.body);
const byId = (id: string) => page().find(`[data-testid="${id}"]`);
const noteWrites = () => api.put.mock.calls.filter(([url]) => String(url).includes('vendor-notes'));
const followUpWrites = () =>
  api.put.mock.calls.filter(
    ([url, body]) => url === REVIEW_WRITE && body?.status === ApplicationStatus.NeedsFollowUp,
  );

let mounted: VueWrapper | null = null;

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.setItem('user', JSON.stringify('alex@market.test'));
  route.query = {};
  notesRead = servedNotes;
  queue = [NADIA];
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ data: {} });
  api.get.mockImplementation((url: string) => {
    if (url === NOTES_READ) return notesRead();
    if (url === '/markets/m1/applications')
      return Promise.resolve({ data: { applications: queue.map((one) => ({ ...one })) } });
    return Promise.resolve({ data: {} });
  });
  api.post.mockImplementation((url: string, body?: { after?: string | null }) => {
    if (!url.endsWith('/review/next')) return Promise.resolve({ data: {} });
    const next = queue[(queue.findIndex((one) => one.id === body?.after) + 1) % queue.length];
    return Promise.resolve({ data: { application: { ...next } } });
  });
  api.put.mockImplementation((url: string, body: { status?: string }) =>
    Promise.resolve({
      data:
        url === REVIEW_WRITE
          ? { application: { ...NADIA, status: body.status, ...servedReview('follow_up') } }
          : {},
    }),
  );
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  localStorage.removeItem('user');
});

async function oneByOne(market: Market) {
  mounted = mount(ApplicationMonitor, {
    props: { market, visible: true },
    attachTo: document.body,
  });
  await flushPromises();
}

async function allView(market: Market) {
  route.query = { vendor: VENDOR };
  mounted = mount(ApplicationsAll, {
    props: { market },
    attachTo: document.body,
    global: { stubs: { ExportVendorsDialog: true, ListFreshness: true } },
  });
  await flushPromises();
}

const VIEWS = [
  {
    view: 'One by one',
    show: oneByOne,
    followUpButton: 'app-monitor-follow-up-button',
    notesBlock: 'app-monitor-notes',
  },
  {
    view: 'the All view',
    show: allView,
    followUpButton: 'applications-all-follow-up',
    notesBlock: 'vendors-detail-notes',
  },
];

async function askForAFollowUp(followUpButton: string) {
  await byId(followUpButton).trigger('click');
  await flushPromises();
}

async function markIt() {
  await page().get('[data-testid="follow-up-window"] form').trigger('submit');
  await flushPromises();
}

async function tryAgain(retry: string) {
  (byId(retry).element as HTMLElement).focus();
  await byId(retry).trigger('click');
  await flushPromises();
}

async function pressKey(key: string, { heldDown = false } = {}) {
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, repeat: heldDown }));
  await flushPromises();
}

const noteBox = () => byId('follow-up-note');
const noteBoxValue = () => (noteBox().element as HTMLTextAreaElement).value;

describe.each(VIEWS)('"Needs a follow-up" from $view', ({ show, followUpButton }) => {
  it('offers no note box while the notes could not be read, and marks without writing one', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    expect(noteBox().exists()).toBe(false);
    expect(byId('follow-up-notes-read-failed').text()).toContain(UNREAD_SENTENCE);

    await markIt();

    expect(followUpWrites()).toHaveLength(1);
    expect(noteWrites()).toEqual([]);
  });

  it('offers no note box while the read is still out, and marks without writing one', async () => {
    notesRead = readStillOut;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    expect(noteBox().exists()).toBe(false);
    expect(byId('follow-up-notes-loading').text()).toBe('Loading…');

    await markIt();

    expect(followUpWrites()).toHaveLength(1);
    expect(noteWrites()).toEqual([]);
  });

  it('opens the box on the note once "Try again" reads it, and saves what is typed', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    notesRead = servedNotes;
    await tryAgain('follow-up-notes-retry');

    expect(byId('follow-up-notes-read-failed').exists()).toBe(false);
    expect(noteBoxValue()).toBe(KEPT);
    expect(document.activeElement).toBe(noteBox().element);

    await noteBox().setValue(TYPED);
    await markIt();

    expect(noteWrites()).toEqual([
      [NOTE_WRITE, { note: TYPED, editedFrom: KEPT }, WITHIN_15_SECONDS],
    ]);
    expect(followUpWrites()).toHaveLength(1);
  });

  it('keeps focus in the dialog while "Try again" reads', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    notesRead = readStillOut;
    await tryAgain('follow-up-notes-retry');

    expect(byId('follow-up-notes-loading').exists()).toBe(true);
    expect(byId('follow-up-window').element.contains(document.activeElement)).toBe(true);
  });

  it('leaves a reviewer typing who will follow up where they are when the read lands', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    const read = holdTheRead();
    await tryAgain('follow-up-notes-retry');
    const owner = byId('follow-up-owner-input');
    (owner.element as HTMLInputElement).focus();
    await owner.setValue('sam');
    read.land(await servedNotes());
    await flushPromises();

    expect(document.activeElement).toBe(owner.element);
    expect((owner.element as HTMLInputElement).value).toBe('sam');
    expect(noteBoxValue()).toBe(KEPT);
  });

  it('hands focus to the new "Try again" when the read fails again', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    const read = holdTheRead();
    await tryAgain('follow-up-notes-retry');
    expect(byId('follow-up-notes-retry').exists()).toBe(false);
    read.fail(SERVER_FAULT);
    await flushPromises();

    expect(document.activeElement).toBe(byId('follow-up-notes-retry').element);
  });

  it('fills the box with the note when the read lands with the dialog open', async () => {
    const read = holdTheRead();
    await show(NOTE_WRITER);
    await askForAFollowUp(followUpButton);
    expect(noteBox().exists()).toBe(false);

    read.land(await servedNotes());
    await flushPromises();

    expect(noteBoxValue()).toBe(KEPT);
  });

  it('keeps the note and the box when a later read fails after a good one', async () => {
    await show(NOTE_WRITER);
    notesRead = failedRead;
    await askForAFollowUp(followUpButton);
    await markIt();
    await flushPromises();
    api.put.mockClear();

    await askForAFollowUp(followUpButton);

    expect(byId('follow-up-notes-read-failed').exists()).toBe(false);
    expect(noteBoxValue()).toBe(KEPT);
  });

  it('shows nothing of the notes to someone who may not write one', async () => {
    notesRead = failedRead;
    await show(NO_NOTE_WRITER);
    await askForAFollowUp(followUpButton);

    expect(byId('follow-up-window').exists()).toBe(true);
    expect(noteBox().exists()).toBe(false);
    expect(byId('follow-up-notes-read-failed').exists()).toBe(false);
    expect(byId('follow-up-notes-loading').exists()).toBe(false);
  });
});

const NOTE_CHANGED_SENTENCE = 'This note changed while you were writing, so yours was not saved.';
const NOTE_CHANGED = {
  isAxiosError: true,
  response: { status: 409, data: { error: NOTE_CHANGED_SENTENCE, code: 'note_changed' } },
};

describe.each(VIEWS)(
  'a note saved on $view names the note it was edited from',
  ({ show, followUpButton, notesBlock }) => {
    const box = () => byId(`${notesBlock}-note-input`);
    const saveFromTheBlock = async () => {
      await box().setValue(TYPED);
      await byId(`${notesBlock}-note-save`).trigger('click');
      await flushPromises();
    };

    it.each([
      { stored: 'the note read', read: servedNotes, editedFrom: KEPT },
      { stored: 'no note', read: noNotes, editedFrom: '' },
    ])('from the block, over $stored', async ({ read, editedFrom }) => {
      notesRead = read;
      await show(NOTE_WRITER);

      await saveFromTheBlock();

      expect(noteWrites()).toEqual([[NOTE_WRITE, { note: TYPED, editedFrom }, WITHIN_15_SECONDS]]);
    });

    it('says why the block did not save over a newer note, and keeps the words', async () => {
      await show(NOTE_WRITER);
      api.put.mockRejectedValue(NOTE_CHANGED);

      await saveFromTheBlock();

      expect(byId(notesBlock).text()).toContain(NOTE_CHANGED_SENTENCE);
      expect((box().element as HTMLTextAreaElement).value).toBe(TYPED);
    });

    it('says why the dialog did not save over a newer note, and marks nothing', async () => {
      await show(NOTE_WRITER);
      api.put.mockRejectedValue(NOTE_CHANGED);
      await askForAFollowUp(followUpButton);
      await noteBox().setValue(TYPED);

      await markIt();

      expect(noteWrites()).toEqual([
        [NOTE_WRITE, { note: TYPED, editedFrom: KEPT }, WITHIN_15_SECONDS],
      ]);
      expect(byId('follow-up-window').text()).toContain(NOTE_CHANGED_SENTENCE);
      expect(noteBoxValue()).toBe(TYPED);
      expect(followUpWrites()).toEqual([]);
    });
  },
);

describe('"Needs a follow-up" on One by one, while a note just saved is read again', () => {
  async function saveANoteAndHoldItsReRead() {
    await oneByOne(NOTE_WRITER);
    await byId('app-monitor-notes-note-input').setValue(TYPED);
    const read = holdTheRead();
    await byId('app-monitor-notes-note-save').trigger('click');
    await flushPromises();
    return read;
  }

  it('moves an untouched box on to the saved note, and marks without writing the older one back', async () => {
    const read = await saveANoteAndHoldItsReRead();
    await askForAFollowUp('app-monitor-follow-up-button');
    expect(noteBoxValue()).toBe(KEPT);

    read.land(await servedNoting(TYPED)());
    await flushPromises();

    expect(noteBoxValue()).toBe(TYPED);

    await markIt();

    expect(noteWrites()).toEqual([
      [NOTE_WRITE, { note: TYPED, editedFrom: KEPT }, WITHIN_15_SECONDS],
    ]);
    expect(followUpWrites()).toHaveLength(1);
  });

  it('leaves the words a reviewer typed in the box as they are', async () => {
    const inTheDialog = 'Wants a corner table';
    const read = await saveANoteAndHoldItsReRead();
    await askForAFollowUp('app-monitor-follow-up-button');
    await noteBox().setValue(inTheDialog);

    read.land(await servedNoting(TYPED)());
    await flushPromises();

    expect(noteBoxValue()).toBe(inTheDialog);
  });
});

describe.each(VIEWS)("the vendor's notes on $view", ({ show, notesBlock }) => {
  it('offer no box to write in while the notes could not be read', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);

    expect(byId(`${notesBlock}-note-input`).exists()).toBe(false);
    expect(byId(`${notesBlock}-note-save`).exists()).toBe(false);
    expect(byId(`${notesBlock}-note-read-failed`).text()).toContain(UNREAD_SENTENCE);
  });

  it('offer no box to write in while the read is still out', async () => {
    notesRead = readStillOut;
    await show(NOTE_WRITER);

    expect(byId(`${notesBlock}-note-input`).exists()).toBe(false);
    expect(byId(`${notesBlock}-note-save`).exists()).toBe(false);
    expect(byId(`${notesBlock}-note-loading`).text()).toBe('Loading…');
  });

  it('open the box on the note once "Try again" reads it', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);

    notesRead = servedNotes;
    await tryAgain(`${notesBlock}-note-retry`);

    const box = byId(`${notesBlock}-note-input`).element as HTMLTextAreaElement;
    expect(byId(`${notesBlock}-note-read-failed`).exists()).toBe(false);
    expect(box.value).toBe(KEPT);
    expect(document.activeElement).toBe(box);
  });

  it('hand focus to the new "Try again" when the read fails again', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);

    const read = holdTheRead();
    await tryAgain(`${notesBlock}-note-retry`);
    expect(byId(`${notesBlock}-note-retry`).exists()).toBe(false);
    read.fail(SERVER_FAULT);
    await flushPromises();

    expect(document.activeElement).toBe(byId(`${notesBlock}-note-retry`).element);
  });

  it('leave a reviewer who pressed a key since "Try again" where they are when the read lands', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);

    const read = holdTheRead();
    await tryAgain(`${notesBlock}-note-retry`);
    const waitedOn = document.activeElement;
    await pressKey('Shift');
    read.land(await servedNotes());
    await flushPromises();

    expect(byId(`${notesBlock}-note-input`).exists()).toBe(true);
    expect(document.activeElement).toBe(waitedOn);
  });

  it('leave a reviewer still holding a key down after "Try again" where they are when the read lands', async () => {
    notesRead = failedRead;
    await show(NOTE_WRITER);

    const read = holdTheRead();
    await tryAgain(`${notesBlock}-note-retry`);
    const waitedOn = document.activeElement;
    await pressKey('Enter', { heldDown: true });
    read.land(await servedNotes());
    await flushPromises();

    expect(byId(`${notesBlock}-note-input`).exists()).toBe(true);
    expect(document.activeElement).toBe(waitedOn);
  });
});

describe("the vendor's notes on One by one, once the reviewer moves to the next card", () => {
  const box = () => byId('app-monitor-notes-note-input');
  const expectCardOf = (email: string) => expect(byId('app-monitor-notes').html()).toContain(email);

  it('leave the card keys acting when "Try again" reads the notes after the move', async () => {
    queue = [NADIA, OMAR];
    notesRead = failedRead;
    await oneByOne(NOTE_WRITER);

    const read = holdTheRead();
    await tryAgain('app-monitor-notes-note-retry');
    await pressKey('n');
    read.land(await servedNotes());
    await flushPromises();

    expectCardOf(NEXT_VENDOR);
    expect(box().exists()).toBe(true);
    expect(document.activeElement).not.toBe(box().element);
  });

  it('leave focus where it is when "Next" moved the card before the read landed', async () => {
    queue = [NADIA, OMAR];
    notesRead = failedRead;
    await oneByOne(NOTE_WRITER);

    const read = holdTheRead();
    await tryAgain('app-monitor-notes-note-retry');
    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();
    read.land(await servedNotes());
    await flushPromises();

    expectCardOf(NEXT_VENDOR);
    expect(box().exists()).toBe(true);
    expect(document.activeElement).not.toBe(box().element);
  });

  it('open an empty box, not the words left unsaved on the last card', async () => {
    queue = [NADIA, OMAR];
    notesRead = noNotes;
    await oneByOne(NOTE_WRITER);

    await box().setValue(TYPED);
    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();

    expectCardOf(NEXT_VENDOR);
    expect((box().element as HTMLTextAreaElement).value).toBe('');
    expect(byId('app-monitor-notes-note-save').attributes('disabled')).toBeDefined();
  });

  const NOT_SAVED = { isAxiosError: true, response: { status: 400, data: {} } };
  const saidOfTheSave = () => byId('app-monitor-notes').find('[role="alert"]');

  async function saveANote() {
    await box().setValue(TYPED);
    await byId('app-monitor-notes-note-save').trigger('click');
    await flushPromises();
  }

  it('say nothing of a note that did not save on the last card', async () => {
    queue = [NADIA, OMAR];
    notesRead = noNotes;
    await oneByOne(NOTE_WRITER);
    api.put.mockRejectedValueOnce(NOT_SAVED);
    await saveANote();
    expect(saidOfTheSave().text()).toBe('The note did not save.');

    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();

    expectCardOf(NEXT_VENDOR);
    expect(saidOfTheSave().exists()).toBe(false);
  });

  it("say nothing when the last card's save fails after the move", async () => {
    queue = [NADIA, OMAR];
    notesRead = noNotes;
    await oneByOne(NOTE_WRITER);
    let fail!: (fault: unknown) => void;
    api.put.mockImplementationOnce(() => new Promise((_land, reject) => (fail = reject)));
    await saveANote();

    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();
    fail(NOT_SAVED);
    await flushPromises();

    expectCardOf(NEXT_VENDOR);
    expect(saidOfTheSave().exists()).toBe(false);
  });

  it('say so again once the reviewer is back on the card whose note did not save', async () => {
    queue = [NADIA, OMAR];
    notesRead = noNotes;
    await oneByOne(NOTE_WRITER);
    api.put.mockRejectedValueOnce(NOT_SAVED);
    await saveANote();

    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();
    await byId('app-monitor-next-button').trigger('click');
    await flushPromises();

    expectCardOf(VENDOR);
    expect(saidOfTheSave().text()).toBe('The note did not save.');
  });
});

describe("a row's notes, shown only once there is one", () => {
  it('stay away while the notes are unread, as with no note', () => {
    mounted = mount(VendorNotes, {
      props: {
        marketId: 'm1',
        email: VENDOR,
        entry: undefined,
        writing: {
          words: '',
          newer: null,
          refusal: '',
          unsaved: false,
          saving: false,
          type: () => {},
          save: () => Promise.resolve(true),
          keep: () => {},
          take: () => {},
          drop: () => {},
        },
        canWrite: true,
        onlyWhenNoted: true,
        unread: { why: 'failed', message: UNREAD_SENTENCE },
        testid: 'attendance-notes',
      },
    });

    expect(mounted.find('[data-testid="attendance-notes"]').exists()).toBe(false);
  });
});

describe('the notes of a market, as a screen holds them', () => {
  function notesOf() {
    let held!: ReturnType<typeof useVendorNotes>;
    mounted = mount(
      defineComponent({
        setup() {
          held = useVendorNotes(ref('m1'));
          return () => null;
        },
      }),
    );
    return held;
  }

  it('say the read is still out until it answers', async () => {
    notesRead = readStillOut;
    const notes = notesOf();
    await flushPromises();

    expect(notes.unread.value).toEqual({ why: 'waiting' });
  });

  it('say why they are unread when the first read fails, and are read after a good one', async () => {
    notesRead = failedRead;
    const notes = notesOf();
    await flushPromises();
    expect(notes.unread.value).toEqual({ why: 'failed', message: UNREAD_SENTENCE });

    notesRead = servedNotes;
    await notes.load();
    expect(notes.unread.value).toBeNull();
    expect(notes.entryFor(VENDOR)?.note).toBe(KEPT);
  });

  it('stay read, with the notes last read, when a later read fails', async () => {
    const notes = notesOf();
    await flushPromises();

    notesRead = failedRead;
    await notes.load();

    expect(notes.unread.value).toBeNull();
    expect(notes.entryFor(VENDOR)?.note).toBe(KEPT);
  });
});
