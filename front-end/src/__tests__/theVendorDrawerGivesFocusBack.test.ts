import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import VendorDrawer from '@/components/VendorDrawer.vue';
import { useVendorDetails } from '@/utils/vendorDetails';

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const Host = defineComponent({
  props: { mounted: { type: Boolean, default: true } },
  setup(props, { expose }) {
    const email = ref<string | null>(null);
    const showOpener = ref(true);
    const details = useVendorDetails(ref(''), ref(null));
    expose({ email, showOpener });
    return () =>
      h('main', [
        showOpener.value
          ? h(
              'button',
              { 'data-testid': 'opener', onClick: () => (email.value = 'nadia@ember.test') },
              'Nadia',
            )
          : null,
        h('button', { 'data-testid': 'elsewhere' }, 'Elsewhere'),
        props.mounted
          ? h(VendorDrawer, {
              market: null,
              details,
              email: email.value,
              tab: 'application',
              onClose: () => (email.value = null),
            })
          : null,
      ]);
  },
});

type HostVm = { email: string | null; showOpener: boolean };

let wrapper: VueWrapper | null = null;

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

async function openFromTheButton() {
  const router = createRouter({ history: createMemoryHistory(), routes: [] });
  wrapper = mount(Host, { attachTo: document.body, global: { plugins: [router] } });
  const opener = byTestId('opener')!;
  opener.focus();
  opener.click();
  await flushPromises();
  expect(document.activeElement).toBe(byTestId('vendors-detail-close'));
  return opener;
}

describe('the vendor drawer opens on its close and gives focus back', () => {
  it.each([
    ['its close', () => byTestId('vendors-detail-close')!.click()],
    ['the scrim', () => byTestId('vendors-detail-overlay')!.click()],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    [
      'the screen, as the address losing `?vendor=` does',
      () => ((wrapper!.vm as unknown as HostVm).email = null),
    ],
  ])('gives focus back to its opener when it closes by %s', async (_how, close) => {
    const opener = await openFromTheButton();

    close();
    await flushPromises();

    expect(byTestId('vendors-detail-close')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('gives focus back when it is unmounted while open', async () => {
    const opener = await openFromTheButton();

    await wrapper!.setProps({ mounted: false });
    await flushPromises();

    expect(document.activeElement).toBe(opener);
  });

  it('moves focus to its close when another vendor is shown in the open drawer, as opening does', async () => {
    await openFromTheButton();
    byTestId('vendor-drawer-tab-application')!.focus();

    (wrapper!.vm as unknown as HostVm).email = 'omar@ember.test';
    await flushPromises();

    expect(document.activeElement).toBe(byTestId('vendors-detail-close'));
  });

  it('gives focus back to its first opener after showing another vendor', async () => {
    const opener = await openFromTheButton();
    (wrapper!.vm as unknown as HostVm).email = 'omar@ember.test';
    await flushPromises();

    byTestId('vendors-detail-close')!.click();
    await flushPromises();

    expect(document.activeElement).toBe(opener);
  });

  it('not when the opener has left the page, and nothing throws', async () => {
    await openFromTheButton();
    (wrapper!.vm as unknown as HostVm).showOpener = false;
    await flushPromises();

    byTestId('vendors-detail-close')!.click();
    await flushPromises();

    expect(document.activeElement).toBe(document.body);
  });
});
