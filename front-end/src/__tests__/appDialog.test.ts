import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref, type PropType } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

type DialogProps = Record<string, unknown>;

const Host = defineComponent({
  props: {
    dialog: { type: Object as PropType<DialogProps>, default: () => ({}) },
    tray: { type: Boolean, default: false },
    actions: { type: Boolean, default: false },
  },
  setup(props, { expose }) {
    const open = ref(false);
    const closes = ref(0);
    const submits = ref(0);
    expose({ open, closes, submits });
    return () =>
      h('main', { 'data-testid': 'page' }, [
        h('button', { 'data-testid': 'opener', onClick: () => (open.value = true) }, 'Open'),
        h(
          AppDialog,
          {
            open: open.value,
            title: 'Choose people',
            testid: 'people',
            confirmLabel: 'Save',
            ...props.dialog,
            onClose: () => {
              closes.value++;
              open.value = false;
            },
            onSubmit: () => {
              submits.value++;
              open.value = false;
            },
          },
          {
            default: () => [
              h('input', { 'data-testid': 'people-find', class: 'field' }),
              h('p', { 'data-testid': 'people-long-row' }, 'A long row of people'),
            ],
            ...(props.tray
              ? { tray: () => h('p', { 'data-testid': 'people-cart' }, 'Chosen') }
              : {}),
            ...(props.actions
              ? { actions: () => h('button', { 'data-testid': 'people-reset' }, 'Reset') }
              : {}),
          },
        ),
      ]);
  },
});

let wrapper: VueWrapper | null = null;

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

interface HostState {
  open: boolean;
  closes: number;
  submits: number;
}

async function openFromTheButton(dialog: DialogProps = {}, tray = false, actions = false) {
  wrapper = mount(Host, { attachTo: document.body, props: { dialog, tray, actions } });
  const opener = byTestId('opener')!;
  opener.focus();
  opener.click();
  await flushPromises();
  return { opener, state: wrapper.vm as unknown as HostState };
}

function windowMarkup(): string {
  const root = byTestId('people-window')!.cloneNode(true) as HTMLElement;
  const comments: Node[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((comment) => comment.parentNode?.removeChild(comment));
  [root, ...root.querySelectorAll('*')].forEach((element) => {
    for (const attribute of [...element.attributes]) {
      if (/^data-v-[0-9a-f]+$/.test(attribute.name)) element.removeAttribute(attribute.name);
    }
  });
  return root.outerHTML;
}

describe('a dialog that asks for none of the new props scrolls whole, in a ScrollBox', () => {
  it('a single form', async () => {
    await openFromTheButton({ error: 'That did not save.' });

    expect(windowMarkup()).toMatchInlineSnapshot(
      `"<div class="dialog-window" role="dialog" aria-modal="true" aria-label="Choose people" data-testid="people-window" tabindex="-1"><button type="button" class="dialog-close" aria-label="Close" data-dialog-close="" data-testid="people-close-button"> × </button><div class="scroll-box dialog-whole" data-scroll-box=""><div class="scroll-box__scroller scroll-box__scroller--y" data-testid="people-scroll"><div class="scroll-box__content"><div class="dialog-parts"><h2 class="dialog-title">Choose people</h2><form class="dialog-body"><input data-testid="people-find" class="field"><p data-testid="people-long-row">A long row of people</p><p class="dialog-error" role="alert" data-testid="people-error">That did not save.</p><footer class="dialog-actions"><button type="button" class="btn btn--secondary" data-testid="people-cancel-button">Cancel</button><button type="submit" class="btn btn--primary" data-testid="people-submit-button">Save</button></footer></form></div></div></div></div></div>"`,
    );
  });

  it('several actions and no footer', async () => {
    await openFromTheButton({ confirmLabel: undefined });

    expect(windowMarkup()).toMatchInlineSnapshot(
      `"<div class="dialog-window" role="dialog" aria-modal="true" aria-label="Choose people" data-testid="people-window" tabindex="-1"><button type="button" class="dialog-close" aria-label="Close" data-dialog-close="" data-testid="people-close-button"> × </button><div class="scroll-box dialog-whole" data-scroll-box=""><div class="scroll-box__scroller scroll-box__scroller--y" data-testid="people-scroll"><div class="scroll-box__content"><div class="dialog-parts"><h2 class="dialog-title">Choose people</h2><div class="dialog-body"><input data-testid="people-find" class="field"><p data-testid="people-long-row">A long row of people</p></div></div></div></div></div></div>"`,
    );
  });

  it.each(['window', 'body'] as const)(
    "several actions, scroll %s: an inner form's submit is its own, and the dialog emits none",
    async (scroll) => {
      wrapper = mount(AppDialog, {
        attachTo: document.body,
        props: { open: true, title: 'Manage market', testid: 'people', scroll },
        slots: {
          default: () =>
            h('form', { 'data-testid': 'people-rename' }, [
              h('button', { type: 'submit' }, 'Save'),
            ]),
        },
      });
      await flushPromises();

      const submit = new Event('submit', { bubbles: true, cancelable: true });
      byTestId('people-rename')!.dispatchEvent(submit);

      expect(wrapper.emitted('submit')).toBeUndefined();
      expect(submit.defaultPrevented).toBe(false);
    },
  );
});

describe('with `closeDisabled`', () => {
  it('nothing closes it, and Cancel and the close control are drawn disabled', async () => {
    const { state } = await openFromTheButton({ closeDisabled: true });
    expect(byTestId('people-close-button')?.hasAttribute('disabled')).toBe(true);
    expect(byTestId('people-cancel-button')?.hasAttribute('disabled')).toBe(true);

    byTestId('people-background')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    byTestId('people-close-button')!.click();
    byTestId('people-cancel-button')!.click();
    await flushPromises();
    expect(state.closes).toBe(0);
    expect(state.open).toBe(true);
  });

  it('every close works again once it ends', async () => {
    const { state } = await openFromTheButton({ closeDisabled: true });
    await wrapper!.setProps({ dialog: { closeDisabled: false } });
    expect(byTestId('people-close-button')?.hasAttribute('disabled')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(state.closes).toBe(1);
  });

  it('a hold released with the focus on the body puts the focus inside the window', async () => {
    await openFromTheButton({ closeDisabled: true });
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);

    await wrapper!.setProps({ dialog: { closeDisabled: false } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-find'));
  });

  it('a hold released with the focus already inside leaves it where it is', async () => {
    await openFromTheButton({ closeDisabled: true });
    byTestId('people-submit-button')!.focus();

    await wrapper!.setProps({ dialog: { closeDisabled: false } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-submit-button'));
  });

  it('a hold released with the focus in another dialog, opened over it, leaves it there', async () => {
    await openFromTheButton({ closeDisabled: true });
    const over = document.createElement('div');
    over.setAttribute('role', 'dialog');
    over.innerHTML = '<button data-testid="over-button">Done</button>';
    document.body.append(over);
    byTestId('over-button')!.focus();

    await wrapper!.setProps({ dialog: { closeDisabled: false } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('over-button'));
  });

  it('a hold released with the focus on the page behind puts the focus inside the window', async () => {
    await openFromTheButton({ closeDisabled: true });
    byTestId('opener')!.focus();

    await wrapper!.setProps({ dialog: { closeDisabled: false } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-find'));
  });
});

describe('with `confirmDisabled` ending', () => {
  it('the confirm enabled again with the focus on the body puts the focus inside the window', async () => {
    await openFromTheButton({ confirmDisabled: true });
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);

    await wrapper!.setProps({ dialog: { confirmDisabled: false, error: 'That did not save.' } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-find'));
  });

  it.each(['people-find', 'people-cancel-button'])(
    'a confirm that toggles as a field is typed leaves the focus on %s',
    async (testid) => {
      await openFromTheButton({ confirmDisabled: true });
      const focused = byTestId(testid)!;
      focused.focus();

      await wrapper!.setProps({ dialog: { confirmDisabled: false } });
      await flushPromises();
      await wrapper!.setProps({ dialog: { confirmDisabled: true } });
      await flushPromises();
      await wrapper!.setProps({ dialog: { confirmDisabled: false } });
      await flushPromises();

      expect(document.activeElement).toBe(focused);
    },
  );

  it('the confirm enabled again with the focus in a dialog over it leaves it there', async () => {
    await openFromTheButton({ confirmDisabled: true });
    const over = document.createElement('div');
    over.setAttribute('role', 'dialog');
    over.innerHTML = '<button data-testid="over-button">Done</button>';
    document.body.append(over);
    byTestId('over-button')!.focus();

    await wrapper!.setProps({ dialog: { confirmDisabled: false } });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('over-button'));
  });
});

describe('with a `submission`', () => {
  interface Writing {
    open: boolean;
    closes: number;
    answers: Array<ReturnType<typeof held>>;
    press: (index: number) => void;
  }

  function held() {
    let resolve!: () => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const WritingHost = defineComponent({
    props: {
      count: { type: Number, default: 1 },
      says: { type: String as PropType<'dialog' | 'self'>, default: 'dialog' },
      dialog: { type: Object as PropType<DialogProps>, default: () => ({}) },
    },
    setup(props, { expose }) {
      const open = ref(false);
      const closes = ref(0);
      const answers: Array<ReturnType<typeof held>> = [];
      const submissions = Array.from({ length: props.count }, () =>
        useDialogSubmit({
          opening: () => open.value,
          failure: 'It did not save.',
          says: props.says,
        }),
      );
      function press(index: number) {
        const answer = held();
        answers.push(answer);
        void submissions[index]!.submit(() => answer.promise);
      }
      expose({ open, closes, answers, press });
      return () =>
        h('main', [
          h('button', { 'data-testid': 'opener', onClick: () => (open.value = true) }, 'Open'),
          h(
            AppDialog,
            {
              open: open.value,
              title: 'Rename',
              testid: 'people',
              confirmLabel: 'Save',
              submission: props.count === 1 ? submissions[0] : submissions,
              ...props.dialog,
              onClose: () => {
                closes.value++;
                open.value = false;
              },
              onSubmit: () => press(0),
            },
            { default: () => h('input', { 'data-testid': 'people-find', class: 'field' }) },
          ),
        ]);
    },
  });

  async function openWriting(props: Record<string, unknown> = {}) {
    wrapper = mount(WritingHost, { attachTo: document.body, props });
    const opener = byTestId('opener')!;
    opener.focus();
    opener.click();
    await flushPromises();
    return wrapper.vm as unknown as Writing;
  }

  async function confirm() {
    byTestId('people-window')!.querySelector('form')!.requestSubmit();
    await flushPromises();
  }

  function tryEveryClose() {
    byTestId('people-background')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    byTestId('people-close-button')!.click();
    byTestId('people-cancel-button')!.click();
  }

  const disabled = (testid: string) => byTestId(testid)!.hasAttribute('disabled');

  it('refuses every close and disables the confirm while it sends, and gives them back after', async () => {
    const state = await openWriting();
    await confirm();

    expect(disabled('people-close-button')).toBe(true);
    expect(disabled('people-cancel-button')).toBe(true);
    expect(disabled('people-submit-button')).toBe(true);
    tryEveryClose();
    await flushPromises();
    expect(state.closes).toBe(0);
    expect(state.open).toBe(true);

    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();
    expect(disabled('people-close-button')).toBe(false);
    expect(disabled('people-submit-button')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(state.closes).toBe(1);
  });

  it('says its refusal in the error line, and drops it when a field changes', async () => {
    const state = await openWriting();
    await confirm();
    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();

    expect(byTestId('people-error')?.textContent?.trim()).toBe('It did not save.');
    expect(byTestId('people-error')?.getAttribute('role')).toBe('alert');

    byTestId('people-find')!.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(byTestId('people-error')).toBeNull();
  });

  it('says its own `error` over the refusal', async () => {
    const state = await openWriting({ dialog: { error: 'The amount is too large.' } });
    await confirm();
    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();

    expect(byTestId('people-error')?.textContent?.trim()).toBe('The amount is too large.');
  });

  it("says nothing in the error line under `says: 'self'`", async () => {
    const state = await openWriting({ says: 'self' });
    await confirm();
    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();

    expect(byTestId('people-error')).toBeNull();
  });

  it('with several, holds while any one sends and says none of their refusals', async () => {
    const state = await openWriting({ count: 2 });
    state.press(1);
    await flushPromises();

    expect(disabled('people-cancel-button')).toBe(true);
    expect(disabled('people-submit-button')).toBe(true);
    tryEveryClose();
    await flushPromises();
    expect(state.closes).toBe(0);

    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();
    expect(disabled('people-cancel-button')).toBe(false);
    expect(byTestId('people-error')).toBeNull();
  });

  it('keeps a confirm disabled by its own prop once the send is over', async () => {
    const state = await openWriting({ dialog: { confirmDisabled: true } });
    state.press(0);
    await flushPromises();
    state.answers[0]!.resolve();
    await flushPromises();

    expect(disabled('people-submit-button')).toBe(true);
  });

  it('puts the focus back inside the window when its hold ends with a refusal', async () => {
    const state = await openWriting();
    await confirm();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);

    state.answers[0]!.reject(new Error('Network Error'));
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-find'));
  });
});

describe('its title', () => {
  it('is the `title` string, which also names the dialog', async () => {
    await openFromTheButton();
    expect(document.querySelector('.dialog-title')?.textContent).toBe('Choose people');
    expect(byTestId('people-window')?.getAttribute('aria-label')).toBe('Choose people');
  });

  it('draws an address in it so it breaks only before its "@" or a dot, the string naming the dialog', async () => {
    const words = 'Remove e2e-remove-hyphen-name@example.com from this organization?';
    await openFromTheButton({ title: words });
    const title = document.querySelector('.dialog-title')!;
    expect(title.textContent).toBe(words);
    expect([...title.querySelectorAll('.email-address')].map((half) => half.textContent)).toEqual([
      'e2e-remove-hyphen-name',
      '@example.com',
    ]);
    expect([...title.querySelectorAll('.email-address-break')].map((p) => p.textContent)).toEqual([
      '@example',
      '.com',
    ]);
    expect(
      [...title.querySelectorAll('.email-address-held')].map((run) => run.textContent),
    ).toEqual(['-r', '-h', '-n']);
    expect(byTestId('people-window')?.getAttribute('aria-label')).toBe(words);
  });
});

describe('its error line', () => {
  it('is announced, as an alert', async () => {
    await openFromTheButton({ error: 'That did not save.' });
    expect(byTestId('people-error')?.getAttribute('role')).toBe('alert');
  });
});

describe('its sizes', () => {
  it.each([
    ['narrow', 'dialog-window'],
    ['wide', 'dialog-window dialog-window--wide'],
    ['broad', 'dialog-window dialog-window--broad'],
  ])('%s', async (size, className) => {
    await openFromTheButton({ size });

    expect(byTestId('people-window')!.className).toBe(className);
  });
});

describe('with `scroll="body"`', () => {
  const body = { scroll: 'body' };

  it('only the body scrolls: the title, close, error and actions are outside it', async () => {
    await openFromTheButton({ ...body, error: 'That did not save.' });

    const scroller = byTestId('people-body')!;
    expect(byTestId('people-window')!.classList).toContain('dialog-window--body');
    expect(scroller.contains(byTestId('people-find'))).toBe(true);
    expect(scroller.contains(byTestId('people-long-row'))).toBe(true);
    for (const pinned of ['close-button', 'error', 'cancel-button', 'submit-button']) {
      expect(byTestId(`people-${pinned}`), pinned).not.toBeNull();
      expect(scroller.contains(byTestId(`people-${pinned}`)), pinned).toBe(false);
    }
    expect(scroller.contains(document.querySelector('.dialog-title'))).toBe(false);
  });

  it('the body, the error and the actions are still one form', async () => {
    const { state } = await openFromTheButton(body);

    const form = byTestId('people-find')!.closest('form')!;
    expect(form.contains(byTestId('people-submit-button'))).toBe(true);
    expect(byTestId('people-submit-button')!.getAttribute('type')).toBe('submit');
    form.dispatchEvent(new Event('submit'));
    await flushPromises();

    expect(state.submits).toBe(1);
    expect(state.closes).toBe(0);
  });

  it('a disabled confirm makes Enter inert, as today', async () => {
    await openFromTheButton({ ...body, confirmDisabled: true });

    expect((byTestId('people-submit-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a dialog of several actions scrolls its body too', async () => {
    await openFromTheButton({ ...body, confirmLabel: undefined });

    expect(byTestId('people-body')!.contains(byTestId('people-find'))).toBe(true);
    expect(byTestId('people-cancel-button')).toBeNull();
  });

  it('opens on its first control and gives focus back on close', async () => {
    const { opener } = await openFromTheButton(body);

    expect(document.activeElement).toBe(byTestId('people-find'));
    byTestId('people-close-button')!.click();
    await flushPromises();

    expect(byTestId('people-window')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('a destructive one opens on Cancel', async () => {
    await openFromTheButton({ ...body, destructive: true });

    expect(document.activeElement).toBe(byTestId('people-cancel-button'));
  });

  it.each([
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['the scrim', () => byTestId('people-background')!.click()],
    ['Cancel', () => byTestId('people-cancel-button')!.click()],
  ])('closes by %s, never as a save', async (_how, close) => {
    const { opener, state } = await openFromTheButton(body);

    close();
    await flushPromises();

    expect(state.closes).toBe(1);
    expect(state.submits).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('holds the page behind inert while open', async () => {
    await openFromTheButton(body);

    expect(byTestId('opener')!.closest('[inert]')).not.toBeNull();
    expect(byTestId('people-find')!.closest('[inert]')).toBeNull();
    byTestId('people-close-button')!.click();
    await flushPromises();

    expect(byTestId('opener')!.closest('[inert]')).toBeNull();
  });

  it.each([
    ['the body scrolls and it asks', { scroll: 'body', fitsContentOnAPhone: true }, true],
    ['the body scrolls and it does not ask', { scroll: 'body' }, false],
    ['the window scrolls, whatever it asks', { fitsContentOnAPhone: true }, false],
  ] as const)('fits its content on a phone only when %s', async (_when, dialog, fits) => {
    await openFromTheButton(dialog);

    expect(byTestId('people-window')!.classList.contains('dialog-window--fits')).toBe(fits);
  });
});

function scrollBodyTo(
  top: number,
  { scrollHeight = 1000, clientHeight = 300 } = {},
  testid = 'people-body',
) {
  const scroller = byTestId(testid)!;
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: clientHeight });
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event('scroll'));
}

describe('the edge shades', () => {
  const shades = () => ({
    top: byTestId('people-shade-top') !== null,
    bottom: byTestId('people-shade-bottom') !== null,
  });

  it('show only while there is more that way, as the body scrolls', async () => {
    await openFromTheButton({ scroll: 'body' });

    scrollBodyTo(0);
    await flushPromises();
    expect(shades()).toEqual({ top: false, bottom: true });

    scrollBodyTo(350);
    await flushPromises();
    expect(shades()).toEqual({ top: true, bottom: true });

    scrollBodyTo(700);
    await flushPromises();
    expect(shades()).toEqual({ top: true, bottom: false });

    scrollBodyTo(0);
    await flushPromises();
    expect(shades()).toEqual({ top: false, bottom: true });
  });

  it('a body that fits draws none', async () => {
    await openFromTheButton({ scroll: 'body' });

    scrollBodyTo(0, { scrollHeight: 300, clientHeight: 300 });
    await flushPromises();

    expect(shades()).toEqual({ top: false, bottom: false });
  });

  it('a window that scrolls whole shades its edges too, with its close left where it was', async () => {
    await openFromTheButton();
    expect(byTestId('people-body')).toBeNull();
    expect(shades()).toEqual({ top: false, bottom: false });

    scrollBodyTo(350, {}, 'people-scroll');
    await flushPromises();

    expect(shades()).toEqual({ top: true, bottom: true });
    const scroller = byTestId('people-scroll')!;
    expect(scroller.contains(document.querySelector('.dialog-title'))).toBe(true);
    expect(scroller.contains(byTestId('people-find'))).toBe(true);
    expect(scroller.contains(byTestId('people-submit-button'))).toBe(true);
    expect(scroller.contains(byTestId('people-close-button'))).toBe(false);
  });
});

describe('the tray', () => {
  it('is pinned between the body and the actions', async () => {
    await openFromTheButton({ scroll: 'body', error: 'That did not save.' }, true);

    const tray = byTestId('people-tray')!;
    expect(tray.contains(byTestId('people-cart'))).toBe(true);
    expect(byTestId('people-body')!.contains(tray)).toBe(false);
    const form = byTestId('people-find')!.closest('form')!;
    const order = [...form.children].map((child) => {
      const part = child.matches('[data-scroll-box]') ? child.firstElementChild! : child;
      return part.getAttribute('data-testid') ?? part.className;
    });
    expect(order).toEqual(['people-body', 'people-tray', 'people-error', 'dialog-actions']);
  });

  it('is in a dialog of several actions too', async () => {
    await openFromTheButton({ scroll: 'body', confirmLabel: undefined }, true);

    expect(byTestId('people-tray')!.contains(byTestId('people-cart'))).toBe(true);
  });

  it('is not drawn when not given', async () => {
    await openFromTheButton({ scroll: 'body' });

    expect(byTestId('people-tray')).toBeNull();
  });
});

describe('its footer', () => {
  it('with `confirmLabel` it is the Cancel and the submit, and the body is the form', async () => {
    await openFromTheButton();

    expect(byTestId('people-find')!.closest('form')).not.toBeNull();
    expect(byTestId('people-cancel-button')).not.toBeNull();
    expect(byTestId('people-submit-button')).not.toBeNull();
  });

  it('with `confirmLabel` and the slot, the slot takes its place in the one form', async () => {
    await openFromTheButton({}, false, true);

    expect(byTestId('people-reset')!.closest('form')).toBe(
      byTestId('people-find')!.closest('form'),
    );
    expect(byTestId('people-cancel-button')).toBeNull();
  });

  it.each(['window', 'body'] as const)(
    'with the slot alone, scroll %s, it draws and the body is no form',
    async (scroll) => {
      await openFromTheButton({ scroll, confirmLabel: undefined }, false, true);

      const reset = byTestId('people-reset')!;
      expect(reset.closest('footer')!.classList).toContain('dialog-actions');
      expect(reset.closest('form')).toBeNull();
      expect(byTestId('people-find')!.closest('form')).toBeNull();
      expect(byTestId('people-cancel-button')).toBeNull();
      expect(byTestId('people-submit-button')).toBeNull();
    },
  );

  it('with the slot alone it stays outside the body that scrolls', async () => {
    await openFromTheButton({ scroll: 'body', confirmLabel: undefined }, false, true);

    expect(byTestId('people-body')!.contains(byTestId('people-reset'))).toBe(false);
  });

  it("with the slot alone an inner form's submit is its own", async () => {
    wrapper = mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Permissions', testid: 'people', scroll: 'body' },
      slots: {
        default: () => h('form', { 'data-testid': 'people-rename' }),
        actions: () => h('button', 'Reset'),
      },
    });
    await flushPromises();

    const submit = new Event('submit', { bubbles: true, cancelable: true });
    byTestId('people-rename')!.dispatchEvent(submit);

    expect(wrapper.emitted('submit')).toBeUndefined();
    expect(submit.defaultPrevented).toBe(false);
  });

  it('with neither there is none', async () => {
    await openFromTheButton({ confirmLabel: undefined });

    expect(document.querySelector('.dialog-actions')).toBeNull();
  });
});

describe('a dialog with nothing to focus', () => {
  const TALLER_THAN_IT_SHOWS = { scrollHeight: 1000, clientHeight: 300 };

  const readOnly = (props: DialogProps) =>
    mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Who may do what', testid: 'people', ...props } as never,
      slots: { default: () => h('p', 'A row to read') },
    });

  function overflowing() {
    for (const [name, value] of Object.entries(TALLER_THAN_IT_SHOWS)) {
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
    }
  }

  afterEach(() => {
    for (const name of Object.keys(TALLER_THAN_IT_SHOWS)) {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    }
  });

  it('but a fold in the body is a control: it opens on the summary, where the keys reach', async () => {
    overflowing();
    wrapper = mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Who may do what', testid: 'people', scroll: 'body' } as never,
      slots: { default: () => h('details', [h('summary', 'More'), h('p', 'A row to read')]) },
    });
    await flushPromises();

    expect(document.activeElement?.tagName).toBe('SUMMARY');
  });

  it('and a body with more to show opens on that body, where the keys scroll it', async () => {
    overflowing();
    wrapper = readOnly({ scroll: 'body' });
    await flushPromises();

    expect(byTestId('people-body')!.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(byTestId('people-body'));
  });

  it('opened from a page, the same', async () => {
    overflowing();
    wrapper = readOnly({ open: false, scroll: 'body' });
    await flushPromises();
    await wrapper.setProps({ open: true });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-body'));
  });

  it('scrolling whole, the same: it opens on what scrolls', async () => {
    overflowing();
    wrapper = readOnly({});
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-scroll'));
  });

  it('and a body that fits opens on its window, as before', async () => {
    wrapper = readOnly({ scroll: 'body' });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-window'));
    expect(byTestId('people-body')!.hasAttribute('tabindex')).toBe(false);
  });

  it('a control to open on still wins over a body with more to show', async () => {
    overflowing();
    await openFromTheButton({ scroll: 'body' });

    expect(document.activeElement).toBe(byTestId('people-find'));
    expect(byTestId('people-body')!.getAttribute('tabindex')).toBe('0');
  });

  it('so does a field in a dialog that scrolls whole, its scroller keeping the stop', async () => {
    overflowing();
    wrapper = mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Who may do what', testid: 'people' },
      slots: {
        default: () => [
          h('input', { 'data-testid': 'people-find', class: 'field' }),
          h('p', 'A row to read'),
        ],
      },
    });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-find'));
    expect(byTestId('people-scroll')!.getAttribute('tabindex')).toBe('0');
  });

  it('a footer button wins too, and the body keeps its Tab stop for the keys', async () => {
    overflowing();
    wrapper = mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Who may do what', testid: 'people', scroll: 'body' },
      slots: {
        default: () => h('p', 'A row to read'),
        actions: () => h('button', { 'data-testid': 'people-done' }, 'Done'),
      },
    });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-done'));
    expect(byTestId('people-body')!.getAttribute('tabindex')).toBe('0');
  });

  it('a body whose only controls may not be first opens on its window', async () => {
    overflowing();
    wrapper = mount(AppDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Who may do what', testid: 'people', scroll: 'body' },
      slots: { default: () => h('button', { 'data-dialog-not-first': '' }, 'Remove') },
    });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('people-window'));
  });
});

describe('a dialog that opens on a picker of several choices (T200)', () => {
  it("opens on the field, never on a chip's Remove, which one stray Enter would take", async () => {
    const options = ['Ana', 'Ben'].map((label) => ({ value: label, label }));
    const wrapper = mount(AppDialog, {
      props: { open: false, title: 'Choose reviewers', testid: 'reviewers', confirmLabel: 'Save' },
      slots: {
        default: () =>
          h(SearchPicker, {
            multiple: true,
            modelValue: ['Ana', 'Ben'],
            groups: [{ options }],
            finds: () => true,
            label: 'Reviewers',
            testid: 'reviewer-picker',
          }),
      },
      attachTo: document.body,
    });

    await wrapper.setProps({ open: true });
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('reviewer-picker-input'));
    wrapper.unmount();
  });
});

describe("the close's place is the title's line, in tokens (T422)", () => {
  const SRC = resolvePath(process.cwd(), 'src');
  const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

  function rule(css: string, selector: string): Record<string, string> {
    const literal = selector.replace(/[\\^$.*+?()[\]{}|#]/g, '\\$&');
    const at = css.search(new RegExp(`(^|\\n)${literal} \\{`));
    expect(at, `${selector} has a rule`).toBeGreaterThanOrEqual(0);
    const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
    return Object.fromEntries(
      body
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(';')
        .map((declaration) => declaration.split(':').map((part) => part.trim()))
        .filter(([property, value]) => property && value)
        .map(([property, ...value]) => [property!, value.join(':')]),
    );
  }

  it('the body and the title take their line height from `--leading`', () => {
    expect(rule(read('assets/base.css'), 'body')['line-height']).toBe('var(--leading)');
    expect(rule(read('components/AppDialog.vue'), '.dialog-title')['line-height']).toBe(
      'var(--leading)',
    );
  });

  it("the close's top is the window's inset and half the title's line, with no pixel written", () => {
    const close = rule(read('components/AppDialog.vue'), '.dialog-close');
    expect(close.top).toBe('calc(var(--space-6) + var(--text-lg) * var(--leading) / 2)');
    expect(close.transform).toBe('translateY(-50%)');
  });

  it("the vendor drawer's close is placed on its name's line by the same tokens", () => {
    const drawer = read('components/VendorDrawer.vue');
    expect(rule(drawer, '.detail-title')['line-height']).toBe('var(--leading)');
    const close = rule(drawer, '.detail-close');
    expect(close.top).toBe('calc(var(--text-lg) * var(--leading) / 2)');
    expect(close.transform).toBe('translateY(-50%)');
  });
});

const RowsHost = defineComponent({
  props: { addable: { type: Boolean, default: true } },
  setup(props, { expose }) {
    const rows = ref(['a', 'b', 'c']);
    const asking = ref(false);
    expose({ rows, asking });
    return () => [
      h(
        AppDialog,
        { open: true, title: 'Table types', testid: 'types' },
        {
          default: () => [
            h(
              'ul',
              rows.value.map((row) =>
                h('li', { key: row }, [
                  h('button', { type: 'button', 'data-testid': `types-menu-${row}` }, row),
                ]),
              ),
            ),
            ...(props.addable
              ? [h('button', { type: 'button', 'data-testid': 'types-add' }, 'Add a type')]
              : []),
          ],
        },
      ),
      h(
        AppDialog,
        { open: asking.value, title: 'Remove the type?', testid: 'ask', confirmLabel: 'Remove' },
        { default: () => [] },
      ),
    ];
  },
});

async function openRows(rows: string[], addable = true) {
  wrapper = mount(RowsHost, { attachTo: document.body, props: { addable } });
  const state = wrapper.vm as unknown as { rows: string[]; asking: boolean };
  state.rows = rows;
  await flushPromises();
  return state;
}

async function theNextFrame() {
  await flushPromises();
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

describe('a row that goes from an open dialog', () => {
  it.each([
    ['first', ['a', 'b', 'c'], 'a', 'types-menu-b'],
    ['middle', ['a', 'b', 'c'], 'b', 'types-menu-c'],
    ['last', ['a', 'b', 'c'], 'c', 'types-add'],
    ['only', ['a'], 'a', 'types-add'],
  ])('the %s row, holding the focus, leaves it on what follows', async (_, rows, gone, next) => {
    const state = await openRows(rows);
    byTestId(`types-menu-${gone}`)!.focus();

    state.rows = rows.filter((row) => row !== gone);
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId(next));
  });

  it('leaves it on the row before when nothing follows', async () => {
    const state = await openRows(['a', 'b'], false);
    byTestId('types-menu-b')!.focus();

    state.rows = ['a'];
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-menu-a'));
  });

  it('leaves it on the window when it was the only control', async () => {
    const state = await openRows(['a'], false);
    byTestId('types-menu-a')!.focus();

    state.rows = [];
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-window'));
  });

  it('brings the focus back when the row had lost it before going', async () => {
    const state = await openRows(['a', 'b']);
    byTestId('types-menu-a')!.focus();
    byTestId('types-menu-a')!.blur();

    state.rows = ['b'];
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-menu-b'));
  });

  it('does not move a focus that is elsewhere in the dialog', async () => {
    const state = await openRows(['a', 'b', 'c']);
    byTestId('types-menu-c')!.focus();

    state.rows = ['b', 'c'];
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-menu-c'));
  });

  it('leaves the focus where whoever removed the row put it', async () => {
    const state = await openRows(['a', 'b']);
    byTestId('types-menu-a')!.focus();

    state.rows = ['b'];
    await nextTick();
    byTestId('types-add')!.focus();
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-add'));
  });

  it('gets the focus back when its row went while a dialog over it held the focus', async () => {
    const state = await openRows(['a', 'b']);
    byTestId('types-menu-a')!.focus();
    state.asking = true;
    await flushPromises();

    state.rows = ['b'];
    await theNextFrame();
    state.asking = false;
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId('types-menu-b'));
  });

  it.each(['a', 'b'])('keeps the focus on row %s when the rows change places', async (row) => {
    const state = await openRows(['a', 'b']);
    byTestId(`types-menu-${row}`)!.focus();

    state.rows = ['b', 'a'];
    await theNextFrame();

    expect(document.activeElement).toBe(byTestId(`types-menu-${row}`));
  });
});
