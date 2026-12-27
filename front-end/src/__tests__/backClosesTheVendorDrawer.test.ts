import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { createRouter, createWebHistory, type Router } from 'vue-router';
import { useVendorDrawer } from '@/utils/vendorDrawer';

const ANA = 'ana@ember.test';
const BEN = 'ben@ember.test';

type Drawer = ReturnType<typeof useVendorDrawer>;

const Page = defineComponent({
  setup(_, { expose }) {
    const drawer = useVendorDrawer();
    expose({ drawer });
    return () => h('main', drawer.email.value ?? 'closed');
  },
});

let wrapper: VueWrapper | null = null;
let router: Router;
let drawer: Drawer;

async function landed() {
  await new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
  await flushPromises();
}

async function back() {
  const done = landed();
  router.back();
  await done;
}

async function begin(start: string) {
  window.history.replaceState(null, '', '/markets');
  router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/markets', component: { render: () => h('p', 'markets') } },
      { path: '/vendors', component: Page },
    ],
  });
  await router.push('/markets');
  await router.isReady();
  await router.push(start);
  wrapper = mount(Page, { global: { plugins: [router] } });
  await flushPromises();
  drawer = (wrapper.vm as unknown as { drawer: Drawer }).drawer;
}

const path = () => router.currentRoute.value.fullPath;

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('opening the drawer is a step; Back takes it back', () => {
  it('Back with the drawer open closes it and stays on the page, its filter kept', async () => {
    await begin('/vendors?q=gold');
    drawer.open(ANA);
    await flushPromises();
    expect(path()).toBe(`/vendors?q=gold&vendor=${ANA}`);
    expect(drawer.email.value).toBe(ANA);

    await back();
    expect(path()).toBe('/vendors?q=gold');
    expect(drawer.email.value).toBeNull();

    await back();
    expect(path()).toBe('/markets');
  });

  it('changing the tab and opening another vendor are no steps: one Back closes the drawer', async () => {
    await begin('/vendors');
    drawer.open(ANA);
    await flushPromises();
    drawer.setTab('assignments');
    await flushPromises();
    drawer.setTab('history');
    await flushPromises();
    drawer.open(BEN, 'payment');
    await flushPromises();
    expect(drawer.email.value).toBe(BEN);
    expect(drawer.tab.value).toBe('payment');

    await back();
    expect(path()).toBe('/vendors');
    expect(drawer.email.value).toBeNull();
  });

  it('closing takes the step back, so a Back after it goes to the page before', async () => {
    await begin('/vendors');
    drawer.open(ANA);
    await flushPromises();
    drawer.setTab('history');
    await flushPromises();

    const closed = landed();
    drawer.close();
    await closed;
    expect(path()).toBe('/vendors');
    expect(drawer.email.value).toBeNull();

    await back();
    expect(path()).toBe('/markets');
  });

  it('a second close before the first has landed takes no second step', async () => {
    await begin('/vendors');
    drawer.open(ANA);
    await flushPromises();

    const go = window.history.go.bind(window.history);
    const later = vi.spyOn(window.history, 'go').mockImplementation((delta) => {
      setTimeout(() => go(delta), 10);
    });
    const closed = landed();
    drawer.close();
    drawer.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flushPromises();
    expect(path()).toBe('/vendors');
    later.mockRestore();

    drawer.open(BEN);
    await flushPromises();
    const again = landed();
    drawer.close();
    await again;
    expect(path()).toBe('/vendors');
    await back();
    expect(path()).toBe('/markets');
  });

  it('the entry before is the same page however its address was spelled', async () => {
    await begin('/vendors?q=gold+wing');
    router.options.history.replace('/vendors?q=gold%20wing');
    drawer.open(ANA);
    await flushPromises();
    expect(router.options.history.state.back).toBe('/vendors?q=gold%20wing');

    const closed = landed();
    drawer.close();
    await closed;
    expect(router.currentRoute.value.path).toBe('/vendors');
    expect(router.currentRoute.value.query).toEqual({ q: 'gold wing' });

    await back();
    expect(path()).toBe('/markets');
  });
});

describe('a drawer reached by a link', () => {
  it('opens, and closing it stays on the page', async () => {
    await begin(`/vendors?vendor=${encodeURIComponent(ANA)}&vendorTab=history`);
    expect(drawer.email.value).toBe(ANA);
    expect(drawer.tab.value).toBe('history');

    drawer.close();
    await flushPromises();
    expect(path()).toBe('/vendors');
    expect(drawer.email.value).toBeNull();

    await back();
    expect(path()).toBe('/markets');
  });

  it('a drawer opened again after one closed in place is a step of its own', async () => {
    await begin(`/vendors?vendor=${encodeURIComponent(ANA)}`);
    drawer.close();
    await flushPromises();

    drawer.open(BEN);
    await flushPromises();
    await back();
    expect(path()).toBe('/vendors');

    await back();
    expect(path()).toBe('/markets');
  });

  it('a page whose address changed under the open drawer is replaced, not left', async () => {
    await begin('/vendors');
    drawer.open(ANA);
    await flushPromises();
    await router.replace({ query: { ...router.currentRoute.value.query, q: 'silver' } });

    drawer.close();
    await flushPromises();
    expect(path()).toBe('/vendors?q=silver');
  });
});
