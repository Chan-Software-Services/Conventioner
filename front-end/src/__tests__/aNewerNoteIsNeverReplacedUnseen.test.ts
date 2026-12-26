import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';

import VendorNotes from '@/components/VendorNotes.vue';
import { useVendorNotes } from '@/utils/vendorNotes';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const VENDOR = 'nadia@ember.test';
const COLLEAGUE = 'alex@market.test';
const ME = 'sam@market.test';
const KEPT = 'Met at the spring fair';
const TYPED = 'Call back about power';
const THEIRS = 'Needs a table by the door';
const THIRD = 'Arrives at ten';
const EDITED_AT = '2026-09-16T10:00:00+00:00';
const NOTE_CHANGED_SENTENCE = 'This note changed while you were writing, so yours was not saved.';
const NOTE_CHANGED = {
  isAxiosError: true,
  response: { status: 409, data: { error: NOTE_CHANGED_SENTENCE, code: 'note_changed' } },
};
const OFFLINE = { isAxiosError: true, response: undefined };
const NOT_SAVED = { isAxiosError: true, response: { status: 400, data: {} } };

interface Served {
  note: string;
  noteEditedBy?: string | null;
  noteEditedAt?: string | null;
  request?: string;
}

const entryOf = ({
  note,
  noteEditedBy = COLLEAGUE,
  noteEditedAt = EDITED_AT,
  request = '',
}: Served) => ({
  request,
  note,
  noteEditedBy,
  noteEditedAt,
  fromSheet: null,
  requestHandledAt: null,
  requestHandledBy: null,
});

let stored: Served | null = { note: KEPT };
let readFails = false;
const serveNotes = () =>
  readFails
    ? Promise.reject(OFFLINE)
    : Promise.resolve({ data: { notes: stored ? { [VENDOR]: entryOf(stored) } : {} } });

let mounted: VueWrapper | null = null;
let notes!: ReturnType<typeof useVendorNotes>;
let changed = 0;

beforeEach(() => {
  localStorage.setItem('user', JSON.stringify(ME));
  stored = { note: KEPT };
  readFails = false;
  changed = 0;
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ data: {} });
  api.get.mockImplementation(serveNotes);
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  localStorage.removeItem('user');
  vi.useRealTimers();
});

const shown = ref(true);
const market = ref('m1');

async function block(props: { onlyWhenNoted?: boolean } = {}) {
  shown.value = true;
  market.value = 'm1';
  mounted = mount(
    defineComponent({
      setup() {
        notes = useVendorNotes(market, { changed: () => (changed += 1) });
        return () =>
          shown.value
            ? h(VendorNotes, {
                marketId: market.value,
                email: VENDOR,
                entry: notes.entryFor(VENDOR),
                writing: notes.writing(VENDOR),
                canWrite: true,
                testid: 'notes',
                ...props,
              })
            : null;
      },
    }),
    { attachTo: document.body },
  );
  await flushPromises();
}

const byId = (id: string) => mounted!.find(`[data-testid="${id}"]`);
const box = () => byId('notes-note-input').element as HTMLTextAreaElement;
const save = () => byId('notes-note-save').element as HTMLButtonElement;
const newer = () => byId('notes-newer');
const keep = () => byId('notes-newer-keep');
const theirs = () => byId('notes-newer-theirs');
const status = () => mounted!.find('[role="status"]').text();
const saidOfTheSave = () => mounted!.find('[role="alert"]');
const details = () => byId('notes').element as HTMLDetailsElement;
const writes = () => api.put.mock.calls.map(([, body]) => body);

async function type(words: string) {
  await byId('notes-note-input').setValue(words);
}

async function readAgain() {
  await notes.load();
  await flushPromises();
}

async function colleagueSaves(note: string, by: string | null = COLLEAGUE) {
  stored = { note, noteEditedBy: by };
  await readAgain();
}

async function pressSave() {
  await byId('notes-note-save').trigger('click');
  await flushPromises();
}

async function press(choice: 'keep' | 'theirs') {
  await (choice === 'keep' ? keep() : theirs()).trigger('click');
  await flushPromises();
}

function refuseOver(note: string) {
  api.put.mockImplementationOnce(() => {
    stored = { note };
    return Promise.reject(NOTE_CHANGED);
  });
}

function serveWhatIsSaved() {
  api.put.mockImplementation((_url: string, body: { note: string }) => {
    stored = { note: body.note.trim(), noteEditedBy: ME };
    return Promise.resolve({ data: {} });
  });
}

describe('words being typed when the notes are read again', () => {
  it('stay, with the newer note above them saying who and when', async () => {
    await block();
    await type(TYPED);

    await colleagueSaves(THEIRS);

    expect(box().value).toBe(TYPED);
    expect(newer().text()).toContain(`${COLLEAGUE} changed this note while you were writing.`);
    expect(newer().text()).toContain(THEIRS);
    expect(newer().text()).toMatch(/2026/);
  });

  it('are held over the note the box showed, when a read lands while a word is composed', async () => {
    await block();
    const input = byId('notes-note-input');
    await input.trigger('compositionstart');
    box().value = TYPED;
    await input.trigger('input');

    await colleagueSaves(THEIRS);
    await input.trigger('compositionend');
    await flushPromises();

    expect(box().value).toBe(TYPED);
    expect(newer().text()).toContain(THEIRS);
    expect(save().disabled).toBe(true);
    expect(writes()).toEqual([]);
  });

  it('are not there to keep: the box follows a note read again with nothing typed', async () => {
    await block();

    await colleagueSaves(THEIRS);

    expect(box().value).toBe(THEIRS);
    expect(newer().exists()).toBe(false);
  });

  it('keep a space and a new line at their end through a read that brings nothing new', async () => {
    await block();
    await type(`${KEPT} and \n`);
    await readAgain();
    expect(box().value).toBe(`${KEPT} and \n`);

    await type(`${KEPT} \n`);
    await readAgain();

    expect(box().value).toBe(`${KEPT} \n`);
    expect(newer().exists()).toBe(false);
  });

  it('say the line naming the last editor is not theirs while a newer note stands', async () => {
    await block();
    expect(byId('notes-note').find('.vendor-notes-meta').exists()).toBe(true);
    await type(TYPED);
    await colleagueSaves(THEIRS);

    expect(byId('notes-note').findAll(':scope > .vendor-notes-meta')).toHaveLength(0);
  });

  it('are still there after the block was gone and is back, with the block open', async () => {
    await block();
    await type(TYPED);

    shown.value = false;
    await flushPromises();
    shown.value = true;
    await flushPromises();

    expect(box().value).toBe(TYPED);
    expect(details().open).toBe(true);
  });

  it('are gone once the page has moved to another market', async () => {
    await block();
    await type(TYPED);

    market.value = 'm2';
    await flushPromises();

    expect(notes.writing(VENDOR).words).toBe(KEPT);
    expect(notes.writing(VENDOR).unsaved).toBe(false);
  });
});

describe('a block', () => {
  it('with nothing new never opens itself', async () => {
    await block();
    await colleagueSaves(THEIRS);

    expect(details().open).toBe(false);
  });

  it('opens itself for unsaved words, and never closes itself', async () => {
    await block();
    expect(details().open).toBe(false);

    await type(TYPED);
    expect(details().open).toBe(true);

    await type(KEPT);

    expect(details().open).toBe(true);
  });

  it('opens itself again for a newer note it did not have', async () => {
    await block();
    await type(TYPED);
    details().open = false;

    await colleagueSaves(THEIRS);

    expect(details().open).toBe(true);
  });

  it('on a row stays for the words when the note they were typed over is emptied', async () => {
    await block({ onlyWhenNoted: true });
    await type(TYPED);

    await colleagueSaves('');

    expect(box().value).toBe(TYPED);
    expect(newer().text()).toContain('The note is now empty.');
  });

  it('on a row stays with focus in its box when an emptied note is taken', async () => {
    await block({ onlyWhenNoted: true });
    await type(TYPED);
    await colleagueSaves('');

    await press('theirs');

    expect(box().value).toBe('');
    expect(document.activeElement).toBe(box());
  });
});

describe('a save over a note that changed', () => {
  it('keeps the words, reads the notes again and shows the newer note, saving held', async () => {
    await block();
    await type(TYPED);
    refuseOver(THEIRS);

    await pressSave();

    expect(box().value).toBe(TYPED);
    expect(newer().text()).toContain(THEIRS);
    expect(save().disabled).toBe(true);
    const waits = document.getElementById(save().getAttribute('aria-describedby')!)!;
    expect(waits.textContent?.trim()).toBe('Saving waits until you choose.');
    expect(changed).toBe(1);
  });

  it('after "Keep my words", saves them as edited from the note that was shown', async () => {
    await block();
    await type(TYPED);
    refuseOver(THEIRS);
    await pressSave();

    await press('keep');

    expect(newer().exists()).toBe(false);
    expect(document.activeElement).toBe(box());
    expect(save().getAttribute('aria-describedby')).toBeNull();
    serveWhatIsSaved();
    await pressSave();

    expect(writes().at(-1)).toEqual({ note: TYPED, editedFrom: THEIRS });
    expect(saidOfTheSave().exists()).toBe(false);
  });

  it('after "Use theirs", puts their note in the box with nothing left to save', async () => {
    await block();
    await type(TYPED);
    await colleagueSaves(THEIRS);

    await press('theirs');

    expect(box().value).toBe(THEIRS);
    expect(document.activeElement).toBe(box());
    expect(newer().exists()).toBe(false);
    expect(save().disabled).toBe(true);
  });

  it('is shown a third note saved after "Keep my words"', async () => {
    await block();
    await type(TYPED);
    await colleagueSaves(THEIRS);
    await press('keep');
    refuseOver(THIRD);

    await pressSave();

    expect(writes().at(-1)).toEqual({ note: TYPED, editedFrom: THEIRS });
    expect(newer().text()).toContain(THIRD);
    expect(box().value).toBe(TYPED);
  });

  it('keeps the sentence and the words when the notes cannot be read after the refusal', async () => {
    await block();
    await type(TYPED);
    api.put.mockImplementationOnce(() => {
      readFails = true;
      return Promise.reject(NOTE_CHANGED);
    });

    await pressSave();

    expect(saidOfTheSave().text()).toBe(NOTE_CHANGED_SENTENCE);
    expect(box().value).toBe(TYPED);
    expect(save().disabled).toBe(false);
  });

  it('keeps the words and says why when a save failed for another reason', async () => {
    await block();
    await type(TYPED);
    api.put.mockRejectedValueOnce(NOT_SAVED);

    await pressSave();

    expect(saidOfTheSave().text()).toBe('The note did not save.');
    expect(box().value).toBe(TYPED);
    expect(changed).toBe(0);
  });
});

describe('the newer note', () => {
  it('that takes the place of another says it changed again, to the eye and the ear', async () => {
    await block();
    expect(mounted!.find('[role="status"]').exists()).toBe(true);
    expect(status()).toBe('');
    await type(TYPED);
    await colleagueSaves(THEIRS);
    expect(status()).toBe(`${COLLEAGUE} changed this note while you were writing.`);

    await colleagueSaves(THIRD);

    expect(status()).toBe(`${COLLEAGUE} changed this note again while you were writing.`);
    expect(newer().text()).toContain(THIRD);
    expect(newer().text()).not.toContain(THEIRS);
  });

  it('holds both choices for a moment after it was swapped, so no press covers a note unread', async () => {
    await block();
    await type(TYPED);
    await colleagueSaves(THEIRS);
    expect((keep().element as HTMLButtonElement).disabled).toBe(false);
    vi.useFakeTimers();

    await colleagueSaves(THIRD);
    await press('keep');

    expect(newer().exists()).toBe(true);
    expect((keep().element as HTMLButtonElement).disabled).toBe(true);
    expect((theirs().element as HTMLButtonElement).disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    await press('keep');

    expect(newer().exists()).toBe(false);
    expect(box().value).toBe(TYPED);
  });

  it('says the note is now empty when it was emptied', async () => {
    await block();
    await type(TYPED);

    await colleagueSaves('');

    expect(newer().text()).toContain('The note is now empty.');
  });

  it('says so when it was the reader, somewhere else', async () => {
    await block();
    await type(TYPED);

    await colleagueSaves(THEIRS, 'Sam@Market.test');

    expect(newer().text()).toContain(
      'You changed this note somewhere else while you were writing.',
    );
  });

  it('names nobody when nobody is recorded', async () => {
    await block();
    await type(TYPED);

    await colleagueSaves(THEIRS, null);

    expect(newer().text()).toContain('This note changed while you were writing.');
  });
});

describe('a save that is out', () => {
  function holdTheSave() {
    const held: { land: () => void; fail: (fault: unknown) => void } = {
      land: () => {},
      fail: () => {},
    };
    api.put.mockImplementationOnce(
      () =>
        new Promise((land, fail) => Object.assign(held, { land: () => land({ data: {} }), fail })),
    );
    return held;
  }

  it('reads "Saving…", with the box and both choices held', async () => {
    await block();
    await type(TYPED);
    holdTheSave();
    await pressSave();
    expect(save().textContent?.trim()).toBe('Saving…');
    expect(box().disabled).toBe(true);
    expect(save().disabled).toBe(true);

    await colleagueSaves(THEIRS);

    expect((keep().element as HTMLButtonElement).disabled).toBe(true);
    expect((theirs().element as HTMLButtonElement).disabled).toBe(true);
  });

  it('is the one a second asking answers with', async () => {
    await block();
    await type(TYPED);
    const held = holdTheSave();

    const first = notes.writing(VENDOR).save();
    const second = notes.writing(VENDOR).save();

    expect(second).toBe(first);
    held.land();
    await expect(first).resolves.toBe(true);
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('answers without waiting for the read that follows', async () => {
    await block();
    await type(TYPED);
    api.get.mockImplementation(() => new Promise(() => {}));

    await expect(notes.writing(VENDOR).save()).resolves.toBe(true);
    expect(notes.writing(VENDOR).saving).toBe(false);
  });

  it('fails after 15 seconds with the words kept', async () => {
    await block();
    await type(TYPED);
    api.put.mockImplementationOnce(
      (_url: string, _body: unknown, config: { timeout: number }) =>
        new Promise((_land, fail) => setTimeout(() => fail(OFFLINE), config.timeout)),
    );
    vi.useFakeTimers();
    await pressSave();

    await vi.advanceTimersByTimeAsync(14_999);
    expect(save().textContent?.trim()).toBe('Saving…');
    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();

    expect(save().textContent?.trim()).toBe('Save note');
    expect(saidOfTheSave().text()).toBe(
      'You seem to be offline. Check the connection and try again.',
    );
    expect(box().value).toBe(TYPED);
  });

  it('changes nothing when it answers for a market the page has left', async () => {
    await block();
    await type(TYPED);
    const held = holdTheSave();
    await pressSave();
    market.value = 'm2';
    await flushPromises();
    api.get.mockClear();

    held.fail(NOTE_CHANGED);
    await flushPromises();

    expect(notes.writing(VENDOR).refusal).toBe('');
    expect(api.get).not.toHaveBeenCalled();
    expect(changed).toBe(0);
  });
});

describe('a save asked of the words', () => {
  it('answers true with nothing unsaved, sending nothing', async () => {
    await block();

    await expect(notes.writing(VENDOR).save()).resolves.toBe(true);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('answers false while a newer note stands, sending nothing', async () => {
    await block();
    await type(TYPED);
    await colleagueSaves(THEIRS);

    await expect(notes.writing(VENDOR).save()).resolves.toBe(false);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('answers false when the save is refused', async () => {
    await block();
    await type(TYPED);
    refuseOver(THEIRS);

    await expect(notes.writing(VENDOR).save()).resolves.toBe(false);
  });

  it('is nothing to save after "drop"', async () => {
    await block();
    await type(TYPED);

    notes.writing(VENDOR).drop();
    await flushPromises();

    expect(box().value).toBe(KEPT);
    expect(notes.writing(VENDOR).unsaved).toBe(false);
  });
});

describe('a note saved with a new line at its end', () => {
  it('is edited and saved again, though the notes could not be read in between', async () => {
    await block();
    serveWhatIsSaved();
    await type(`${TYPED}\n`);
    readFails = true;
    await pressSave();
    expect(box().value).toBe(`${TYPED}\n`);
    expect(save().disabled).toBe(true);

    await type(`${TYPED}\nand a chair`);
    await pressSave();

    expect(writes().at(-1)).toEqual({ note: `${TYPED}\nand a chair`, editedFrom: TYPED });
  });
});
