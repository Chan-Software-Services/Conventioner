/**
 * A screen holding unsaved work asks before it is dropped (T271).
 *
 * Driven through a real router and a `RouterView`, as a screen meets it: the router's guards only
 * reach a component the routed view rendered. The question is the one `UnsavedWorkDialog`, mounted
 * beside the view as `App.vue` mounts it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import {
  createMemoryHistory,
  createRouter,
  RouterView,
  type RouteLocationNormalized,
  type Router,
} from 'vue-router';
import { defineComponent, h, ref } from 'vue';

import UnsavedWorkDialog from '@/components/UnsavedWorkDialog.vue';
import {
  askToLeave,
  leaveQuestion,
  useUnsavedWork,
  type LeaveQuestion,
} from '@/utils/useUnsavedWork';
import { Refusal } from '@/utils/useSubmit';

const SENTENCE = 'Your work is not saved. Leaving drops it.';

/** Whether the screen holds unsaved work, as the test sets it. */
const unsaved = ref(true);
let inApp: boolean | undefined;

const Work = defineComponent({
  setup() {
    useUnsavedWork(
      inApp === false
        ? { unsaved: () => unsaved.value, inApp }
        : { unsaved: () => unsaved.value, sentence: SENTENCE, inApp },
    );
    return () => h('div', { 'data-testid': 'work' });
  },
});
const TITLE = 'Your note on Ember Ceramics is not saved';
const DROPS = 'Going on without saving drops the words you typed.';

const sentenceNow = ref(DROPS);
const saveWithdrawn = ref(false);

function noteQuestion(
  save?: () => Promise<void>,
  rest: Partial<LeaveQuestion> = {},
): LeaveQuestion {
  return {
    title: TITLE,
    get sentence() {
      return sentenceNow.value;
    },
    dropLabel: 'Drop it',
    get save() {
      return saveWithdrawn.value ? undefined : save;
    },
    ...rest,
  };
}

let itsQuestion: LeaveQuestion;
let itsLeaves:
  ((to: RouteLocationNormalized, from: RouteLocationNormalized) => boolean) | undefined;
let asksFrom: ReturnType<typeof useUnsavedWork>;

const AsksItself = defineComponent({
  setup() {
    asksFrom = useUnsavedWork({
      unsaved: () => unsaved.value,
      ask: () => asksFrom.askFromThisScreen(itsQuestion),
      leaves: itsLeaves,
    });
    return () => h('div', { 'data-testid': 'asks-itself' });
  },
});

const Elsewhere = defineComponent({ render: () => h('div', { 'data-testid': 'elsewhere' }) });

let router: Router;
let wrapper: VueWrapper | null = null;

async function mountAt(at = '/work/a', options: { inApp?: boolean } = {}) {
  inApp = options.inApp;
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/work/:id', component: Work },
      { path: '/asks/:id', component: AsksItself },
      { path: '/elsewhere', component: Elsewhere },
      { path: '/login', name: 'login', component: Elsewhere },
    ],
  });
  await router.push(at);
  await router.isReady();
  const App = defineComponent({ render: () => [h(RouterView), h(UnsavedWorkDialog)] });
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
}

const find = (testid: string) => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const asking = () => find('unsaved-work-window') !== null;
const where = () => router.currentRoute.value.fullPath;

/**
 * Start a move and let it reach its guard, which may then wait on the question. The move comes back
 * boxed: an async function handing back a promise would wait for it, and so for the answer.
 */
async function startMove(to: string): Promise<{ moved: Promise<unknown> }> {
  const moved = router.push(to);
  await flushPromises();
  return { moved };
}

/** Close the question as a person does, and let the move it held settle. */
async function answerBy(how: () => void, moved: Promise<unknown>) {
  how();
  await moved;
  await flushPromises();
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  unsaved.value = true;
  sentenceNow.value = DROPS;
  saveWithdrawn.value = false;
  itsLeaves = undefined;
  // A question a test left open would otherwise be answered by the next one's.
  leaveQuestion.value?.answer(false);
});

describe('a move in the app with unsaved work', () => {
  it('asks before a move to another route, with the screen’s sentence', async () => {
    await mountAt();
    const { moved } = await startMove('/elsewhere');

    expect(asking()).toBe(true);
    expect(find('unsaved-work-window')!.getAttribute('aria-label')).toBe('Leave without saving?');
    expect(find('unsaved-work-sentence')!.textContent?.trim()).toBe(SENTENCE);
    expect(find('unsaved-work-submit-button')!.textContent?.trim()).toBe('Leave');
    expect(find('unsaved-work-cancel-button')!.textContent?.trim()).toBe('Stay');
    // Leave drops the work, so it is drawn destructive and the question opens on Stay.
    expect(find('unsaved-work-submit-button')!.classList.contains('btn--destructive')).toBe(true);
    expect(document.activeElement).toBe(find('unsaved-work-cancel-button'));
    expect(where()).toBe('/work/a');

    await answerBy(() => find('unsaved-work-cancel-button')!.click(), moved);
  });

  it('asks before a move to another path of the same route', async () => {
    await mountAt();
    const { moved } = await startMove('/work/b');
    expect(asking()).toBe(true);
    await answerBy(() => find('unsaved-work-cancel-button')!.click(), moved);
    expect(where()).toBe('/work/a');
  });

  it('stays, with the work, on Stay', async () => {
    await mountAt();
    const { moved } = await startMove('/elsewhere');
    await answerBy(() => find('unsaved-work-cancel-button')!.click(), moved);

    expect(asking()).toBe(false);
    expect(where()).toBe('/work/a');
    expect(find('work')).not.toBeNull();
  });

  it.each([
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['the close control', () => find('unsaved-work-close-button')!.click()],
    ['the scrim', () => find('unsaved-work-background')!.click()],
  ])('stays on %s', async (_how, close) => {
    await mountAt();
    const { moved } = await startMove('/elsewhere');
    await answerBy(close, moved);

    expect(asking()).toBe(false);
    expect(where()).toBe('/work/a');
  });

  it('goes where it was asked on Leave', async () => {
    await mountAt();
    const { moved } = await startMove('/elsewhere');
    await answerBy(() => find('unsaved-work-submit-button')!.click(), moved);

    expect(asking()).toBe(false);
    expect(where()).toBe('/elsewhere');
  });

  it('never asks on a move that changes only the query or the hash', async () => {
    await mountAt();
    await router.replace('/work/a?step=questions');
    await router.push('/work/a?step=questions#preview');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/work/a?step=questions#preview');
  });

  it('never asks on a move to the sign-in page', async () => {
    await mountAt();
    await router.push('/login');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/login');
  });

  it('never asks while nothing is unsaved', async () => {
    unsaved.value = false;
    await mountAt();
    await router.push('/work/b');
    await router.push('/elsewhere');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/elsewhere');
  });

  it('never asks in the app when the screen asks only on unload', async () => {
    await mountAt('/work/a', { inApp: false });
    await router.push('/elsewhere');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/elsewhere');
  });
});

describe('a reload or a close of the tab', () => {
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(event);
    return event;
  };

  it('is asked by the browser only while the work is unsaved', async () => {
    await mountAt();
    expect(unload().defaultPrevented).toBe(true);

    unsaved.value = false;
    expect(unload().defaultPrevented).toBe(false);
  });

  it('is asked on unload by a screen that asks only on unload', async () => {
    await mountAt('/work/a', { inApp: false });
    expect(unload().defaultPrevented).toBe(true);
  });

  it('is never asked once the screen is gone', async () => {
    await mountAt('/work/a', { inApp: false });
    await router.push('/elsewhere');
    await flushPromises();

    expect(unload().defaultPrevented).toBe(false);
  });
});

describe('one question at a time', () => {
  it('answers an open question "stay" when another is asked, and shows the new one', async () => {
    await mountAt();
    const first = askToLeave('The first.');
    const second = askToLeave('The second.');
    await flushPromises();

    await expect(first).resolves.toBe(false);
    expect(find('unsaved-work-sentence')!.textContent?.trim()).toBe('The second.');

    find('unsaved-work-submit-button')!.click();
    await expect(second).resolves.toBe(true);
    await flushPromises();
    expect(asking()).toBe(false);
  });
});

const button = (which: 'cancel' | 'drop' | 'submit' | 'close') =>
  find(`unsaved-work-${which}-button`) as HTMLButtonElement | null;

const pressEscape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

const footer = () => [
  ...find('unsaved-work-window')!.querySelectorAll<HTMLButtonElement>('.dialog-actions button'),
];

async function leaveAsking(save?: () => Promise<void>, rest: Partial<LeaveQuestion> = {}) {
  itsQuestion = noteQuestion(save, rest);
  await mountAt('/asks/a');
  return startMove('/elsewhere');
}

function heldSave() {
  let land!: () => void;
  let refuse!: (why: Error) => void;
  const save = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        land = resolve;
        refuse = reject;
      }),
  );
  return { save, land: () => land(), refuse: (why: Error) => refuse(why) };
}

describe('a screen’s own question that can save', () => {
  it('shows its title and sentence, “Stay”, “Drop it” and “Save it”, and opens on Stay', async () => {
    const { moved } = await leaveAsking(async () => {});

    expect(find('unsaved-work-window')!.getAttribute('aria-label')).toBe(TITLE);
    expect(find('unsaved-work-sentence')!.textContent?.trim()).toBe(DROPS);
    expect(footer().map((each) => [each.dataset.testid, each.textContent?.trim()])).toEqual([
      ['unsaved-work-cancel-button', 'Stay'],
      ['unsaved-work-drop-button', 'Drop it'],
      ['unsaved-work-submit-button', 'Save it'],
    ]);
    expect(button('drop')!.classList.contains('btn--destructive')).toBe(true);
    expect(button('drop')!.type).toBe('button');
    expect(button('submit')!.classList.contains('btn--primary')).toBe(true);
    expect(button('submit')!.type).toBe('submit');
    expect(document.activeElement).toBe(button('cancel'));
    expect(find('unsaved-work-words')).toBeNull();

    await answerBy(() => button('cancel')!.click(), moved);
  });

  it.each([
    ['Stay', () => button('cancel')!.click()],
    ['Escape', pressEscape],
    ['the close control', () => button('close')!.click()],
    ['the scrim', () => find('unsaved-work-background')!.click()],
  ])('stays on %s, saving nothing', async (_how, close) => {
    const save = vi.fn(async () => {});
    const { moved } = await leaveAsking(save);
    await answerBy(close, moved);

    expect(asking()).toBe(false);
    expect(where()).toBe('/asks/a');
    expect(save).not.toHaveBeenCalled();
  });

  it('goes on once “Save it” has landed, holding every button and the close while it is out', async () => {
    const { save, land } = heldSave();
    const { moved } = await leaveAsking(save);
    button('submit')!.click();
    await flushPromises();

    expect(button('submit')!.textContent?.trim()).toBe('Saving…');
    for (const which of ['cancel', 'drop', 'submit', 'close'] as const)
      expect(button(which)!.disabled, which).toBe(true);
    pressEscape();
    find('unsaved-work-background')!.click();
    await flushPromises();
    expect(asking()).toBe(true);
    expect(where()).toBe('/asks/a');

    await answerBy(land, moved);
    expect(asking()).toBe(false);
    expect(where()).toBe('/elsewhere');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stays open with the sentence when “Save it” is refused, every button working again', async () => {
    const { save, refuse, land } = heldSave();
    const { moved } = await leaveAsking(save);
    button('submit')!.click();
    await flushPromises();
    refuse(new Refusal('Your note was not saved.'));
    await flushPromises();

    expect(asking()).toBe(true);
    expect(where()).toBe('/asks/a');
    expect(find('unsaved-work-error')!.textContent?.trim()).toBe('Your note was not saved.');
    expect(button('submit')!.textContent?.trim()).toBe('Save it');
    for (const which of ['cancel', 'drop', 'submit', 'close'] as const)
      expect(button(which)!.disabled, which).toBe(false);
    expect(document.activeElement).toBe(button('cancel'));

    button('submit')!.click();
    await flushPromises();
    await answerBy(land, moved);
    expect(where()).toBe('/elsewhere');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('goes on at “Drop it”, saving nothing', async () => {
    const save = vi.fn(async () => {});
    const { moved } = await leaveAsking(save);
    await answerBy(() => button('drop')!.click(), moved);

    expect(asking()).toBe(false);
    expect(where()).toBe('/elsewhere');
    expect(save).not.toHaveBeenCalled();
  });

  it('offers only “Stay” and its drop when it has no save', async () => {
    const { moved } = await leaveAsking(undefined);

    expect(footer().map((each) => each.textContent?.trim())).toEqual(['Stay', 'Drop it']);
    expect(document.activeElement).toBe(button('cancel'));
    await answerBy(() => button('drop')!.click(), moved);
    expect(where()).toBe('/elsewhere');
  });

  it('reads its sentence and its save while it is open, keeping the focus inside', async () => {
    const { moved } = await leaveAsking(async () => {});
    button('submit')!.focus();

    saveWithdrawn.value = true;
    sentenceNow.value = 'Stay to choose which words to keep.';
    await flushPromises();

    expect(button('submit')).toBeNull();
    expect(find('unsaved-work-sentence')!.textContent?.trim()).toBe(
      'Stay to choose which words to keep.',
    );
    expect(document.activeElement).toBe(button('cancel'));
    await answerBy(() => button('cancel')!.click(), moved);
  });

  it('draws an address in its sentence so that it can break', async () => {
    sentenceNow.value = 'organizer@example.com changed this note while you were writing.';
    const { moved } = await leaveAsking(async () => {});

    const sentence = find('unsaved-work-sentence')!;
    expect(sentence.textContent?.trim()).toBe(sentenceNow.value);
    expect(sentence.querySelector('.email-address')).not.toBeNull();
    await answerBy(() => button('cancel')!.click(), moved);
  });

  it('shows the words it is given whole, their lines kept, in a box that scrolls them', async () => {
    const words = 'Wants a table by the door.\n\n  Pays in cash.';
    const { moved } = await leaveAsking(async () => {}, { words });

    const shown = find('unsaved-work-words')!;
    expect(shown.textContent).toBe(words);
    expect(find('unsaved-work-words-scroll')!.contains(shown)).toBe(true);
    expect(document.activeElement).toBe(button('cancel'));
    await answerBy(() => button('cancel')!.click(), moved);
  });
});

describe('words that a question gains while it is open', () => {
  it('come in their own scrolling box, the focus staying where it was', async () => {
    const gone = ref(false);
    itsQuestion = {
      ...noteQuestion(async () => {}),
      get words() {
        return gone.value ? 'Wants a table by the door.' : undefined;
      },
    };
    await mountAt('/asks/a');
    const { moved } = await startMove('/elsewhere');
    expect(find('unsaved-work-words')).toBeNull();
    button('submit')!.focus();

    gone.value = true;
    await flushPromises();

    expect(find('unsaved-work-words-scroll')!.contains(find('unsaved-work-words'))).toBe(true);
    expect(document.activeElement).toBe(button('submit'));
    await answerBy(() => button('cancel')!.click(), moved);
  });
});

describe('a question that takes the place of another', () => {
  it.each([
    ['while it is open', () => {}],
    ['as soon as it is answered', () => button('drop')!.click()],
  ])('opens on Stay, asked %s', async (_when, answerFirst) => {
    await mountAt();
    const first = askToLeave(noteQuestion(async () => {}));
    await flushPromises();
    button('drop')!.focus();

    answerFirst();
    const second = askToLeave(noteQuestion(async () => {}, { title: 'The second' }));
    await flushPromises();

    await first;
    expect(find('unsaved-work-window')!.getAttribute('aria-label')).toBe('The second');
    expect(document.activeElement).toBe(button('cancel'));
    button('cancel')!.click();
    await expect(second).resolves.toBe(false);
  });

  it('is not answered by the first one’s save landing late', async () => {
    const { save, land } = heldSave();
    await mountAt();
    const first = askToLeave(noteQuestion(save));
    await flushPromises();
    button('submit')!.click();
    const second = askToLeave(noteQuestion(async () => {}));
    await flushPromises();
    await expect(first).resolves.toBe(false);

    land();
    await flushPromises();

    expect(asking()).toBe(true);
    expect(button('submit')!.disabled).toBe(false);
    button('cancel')!.click();
    await expect(second).resolves.toBe(false);
  });
});

describe('a question whose screen is gone', () => {
  it.each([
    ['that asks for itself', '/asks/a'],
    ['that gives a sentence', '/work/a'],
  ])('closes as the move to sign-in goes on, on a screen %s', async (_which, at) => {
    itsQuestion = noteQuestion(async () => {});
    await mountAt(at);
    const { moved } = await startMove('/elsewhere');
    expect(asking()).toBe(true);

    await router.push('/login');
    await moved;
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/login');
  });

  it('answers Stay to what asked it outside a move', async () => {
    await mountAt('/asks/a');
    const answered = asksFrom.askFromThisScreen(noteQuestion(async () => {}));
    await flushPromises();
    expect(asking()).toBe(true);

    await router.push('/login');
    await flushPromises();

    await expect(answered).resolves.toBe(false);
    expect(asking()).toBe(false);
  });

  it('is never opened by a screen that is gone', async () => {
    await mountAt('/asks/a');
    await router.push('/login');
    await flushPromises();

    const late = asksFrom.askFromThisScreen(noteQuestion(async () => {}));
    await flushPromises();

    expect(asking()).toBe(false);
    await expect(late).resolves.toBe(false);
  });
});

describe('a screen that adds moves to those it asks about', () => {
  const vendorChanges = (to: RouteLocationNormalized, from: RouteLocationNormalized) =>
    to.query.vendor !== from.query.vendor;

  it('asks on a move within the page that leaves its work, and on no other', async () => {
    itsQuestion = noteQuestion(async () => {});
    itsLeaves = vendorChanges;
    await mountAt('/asks/a?vendor=one');

    await router.push('/asks/a?vendor=one&tab=payment');
    await flushPromises();
    expect(asking()).toBe(false);

    const { moved } = await startMove('/asks/a?vendor=two');
    expect(asking()).toBe(true);
    await answerBy(() => button('cancel')!.click(), moved);
    expect(where()).toBe('/asks/a?vendor=one&tab=payment');
  });

  it('still never asks on a move to the sign-in page', async () => {
    itsQuestion = noteQuestion(async () => {});
    itsLeaves = () => true;
    await mountAt('/asks/a');

    await router.push('/login');
    await flushPromises();

    expect(asking()).toBe(false);
    expect(where()).toBe('/login');
  });
});
