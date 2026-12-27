import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import AppDialog from '@/components/AppDialog.vue';

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const Host = defineComponent({
  props: { mounted: { type: Boolean, default: true } },
  setup(props, { expose }) {
    const open = ref(false);
    const showOpener = ref(true);
    expose({ open, showOpener });
    return () =>
      h('main', [
        showOpener.value
          ? h('button', { 'data-testid': 'opener', onClick: () => (open.value = true) }, 'Open')
          : null,
        h('button', { 'data-testid': 'elsewhere' }, 'Elsewhere'),
        props.mounted
          ? h(
              AppDialog,
              {
                open: open.value,
                title: 'Rename',
                testid: 'rename',
                confirmLabel: 'Save',
                onClose: () => (open.value = false),
                onSubmit: () => (open.value = false),
              },
              () => h('input', { 'data-testid': 'rename-input', class: 'field' }),
            )
          : null,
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

async function openFromTheButton() {
  wrapper = mount(Host, { attachTo: document.body });
  const opener = byTestId('opener')!;
  opener.focus();
  opener.click();
  await flushPromises();
  expect(document.activeElement).toBe(byTestId('rename-input'));
  return opener;
}

describe('a dialog gives focus back to what opened it', () => {
  it.each([
    ['the close control', () => byTestId('rename-close-button')!.click()],
    ['Cancel', () => byTestId('rename-cancel-button')!.click()],
    ['the backdrop', () => byTestId('rename-background')!.click()],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    [
      'a submit that closes it',
      () => byTestId('rename-input')!.closest('form')!.dispatchEvent(new Event('submit')),
    ],
  ])('when it closes by %s', async (_how, close) => {
    const opener = await openFromTheButton();

    close();
    await flushPromises();

    expect(byTestId('rename-window')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('when it is unmounted while open', async () => {
    const opener = await openFromTheButton();

    await wrapper!.setProps({ mounted: false });
    await flushPromises();

    expect(byTestId('rename-window')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('not when the opener has left the page, and nothing throws', async () => {
    await openFromTheButton();
    (wrapper!.vm as unknown as { showOpener: boolean }).showOpener = false;
    await flushPromises();

    byTestId('rename-close-button')!.click();
    await flushPromises();

    expect(byTestId('rename-window')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('not over a place the parent put focus itself as it closed', async () => {
    await openFromTheButton();
    const elsewhere = byTestId('elsewhere')!;

    (wrapper!.vm as unknown as { open: boolean }).open = false;
    void nextTick(() => elsewhere.focus());
    await flushPromises();

    expect(document.activeElement).toBe(elsewhere);
  });
});
