// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { defineComponent, h, ref, nextTick, type Ref } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';

import { useInertBehind } from '@/utils/useInertBehind';
import { useModalRoot } from '@/utils/useModalRoot';

function buildPage() {
  document.body.innerHTML = `
    <div class="app">
      <header><button id="nav">Menu</button></header>
      <div class="view">
        <div class="content"><button id="publish">Publish market</button></div>
        <div class="scrim"></div>
        <aside class="panel"><button id="close">Close</button></aside>
      </div>
    </div>
  `;
  return {
    header: document.querySelector('header') as HTMLElement,
    content: document.querySelector('.content') as HTMLElement,
    scrim: document.querySelector('.scrim') as HTMLElement,
    panel: document.querySelector('.panel') as HTMLElement,
  };
}

function mountWith(isOpen: Ref<boolean>, parts: () => (HTMLElement | null)[]) {
  return mount(
    defineComponent({
      setup() {
        useInertBehind(isOpen, parts);
        return () => h('div');
      },
    }),
  );
}

enableAutoUnmount(afterEach);

const holdsStill = () => document.documentElement.classList.contains('holds-still');

describe('useInertBehind', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('leaves the page alone while the modal is closed', async () => {
    const page = buildPage();
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);
    await nextTick();

    expect(page.content.hasAttribute('inert')).toBe(false);
    expect(page.header.hasAttribute('inert')).toBe(false);
  });

  it('marks the page content inert while it is open', async () => {
    const page = buildPage();
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();

    expect(page.content.hasAttribute('inert')).toBe(true);
  });

  it('reaches a branch of the page the modal is not inside', async () => {
    const page = buildPage();
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();

    expect(page.header.hasAttribute('inert')).toBe(true);
  });

  it('never marks the modal itself, so the scrim still takes its click', async () => {
    const page = buildPage();
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();

    expect(page.scrim.hasAttribute('inert')).toBe(false);
    expect(page.panel.hasAttribute('inert')).toBe(false);
  });

  it('gives the page back when the modal closes', async () => {
    const page = buildPage();
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();
    open.value = false;
    await nextTick();

    expect(page.content.hasAttribute('inert')).toBe(false);
    expect(page.header.hasAttribute('inert')).toBe(false);
  });

  it('gives it back when the view unmounts while still open', async () => {
    const page = buildPage();
    const open = ref(false);
    const wrapper = mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();
    wrapper.unmount();

    expect(page.content.hasAttribute('inert')).toBe(false);
    expect(page.header.hasAttribute('inert')).toBe(false);
  });

  it('marks the page when it mounts with the modal already open', async () => {
    const page = buildPage();
    const open = ref(true);
    mountWith(open, () => [page.scrim, page.panel]);
    await nextTick();

    expect(page.content.hasAttribute('inert')).toBe(true);
    expect(page.header.hasAttribute('inert')).toBe(true);
  });

  describe('a modal mounted already open, its root bound by template ref', () => {
    function mountOpenModal(isOpen: Ref<boolean>) {
      document.body.innerHTML = `
        <header><button id="nav">Menu</button></header>
        <main><button id="publish">Publish market</button></main>
        <div id="host"></div>
      `;
      const wrapper = mount(
        defineComponent({
          setup() {
            const root = useModalRoot(isOpen);
            return () => h('div', { ref: root, class: 'modal' }, [h('button', 'Close')]);
          },
        }),
        { attachTo: '#host' },
      );
      return {
        wrapper,
        header: document.querySelector('header') as HTMLElement,
        main: document.querySelector('main') as HTMLElement,
        modal: () => document.querySelector('.modal') as HTMLElement,
      };
    }

    it('marks the page once it has mounted', async () => {
      const page = mountOpenModal(ref(true));
      await nextTick();

      expect(page.main.hasAttribute('inert')).toBe(true);
      expect(page.header.hasAttribute('inert')).toBe(true);
      expect(page.modal().hasAttribute('inert')).toBe(false);
    });

    it('gives the page back when it closes', async () => {
      const open = ref(true);
      const page = mountOpenModal(open);
      await nextTick();

      open.value = false;
      await nextTick();

      expect(page.main.hasAttribute('inert')).toBe(false);
      expect(page.header.hasAttribute('inert')).toBe(false);
    });

    it('gives the page back when it unmounts while still open', async () => {
      const page = mountOpenModal(ref(true));
      await nextTick();

      page.wrapper.unmount();

      expect(page.main.hasAttribute('inert')).toBe(false);
      expect(page.header.hasAttribute('inert')).toBe(false);
    });

    it('holds the page again when it reopens', async () => {
      const open = ref(true);
      const page = mountOpenModal(open);
      await nextTick();
      open.value = false;
      await nextTick();

      open.value = true;
      await nextTick();

      expect(page.main.hasAttribute('inert')).toBe(true);
      page.wrapper.unmount();
      expect(page.main.hasAttribute('inert')).toBe(false);
    });
  });

  it('keeps the page inert until the last modal using it has closed', async () => {
    const page = buildPage();
    const outer = ref(false);
    const inner = ref(false);
    mountWith(outer, () => [page.scrim, page.panel]);
    mountWith(inner, () => [page.scrim, page.panel]);

    outer.value = true;
    inner.value = true;
    await nextTick();
    expect(page.content.hasAttribute('inert')).toBe(true);

    inner.value = false;
    await nextTick();
    expect(page.content.hasAttribute('inert')).toBe(true);

    outer.value = false;
    await nextTick();
    expect(page.content.hasAttribute('inert')).toBe(false);
  });

  it('keeps a dialog opened on top live when the modal beneath walks again', async () => {
    document.body.innerHTML = `
      <div class="view">
        <div class="content"><button>Publish market</button></div>
        <div class="beneath"><section class="first"></section><section class="second"></section></div>
        <div class="on-top"><button>Confirm</button></div>
      </div>
    `;
    const content = document.querySelector('.content') as HTMLElement;
    const onTop = document.querySelector('.on-top') as HTMLElement;
    const beneathPart = ref(document.querySelector('.first') as HTMLElement);
    const beneathOpen = ref(true);
    const onTopOpen = ref(false);
    mountWith(beneathOpen, () => [beneathPart.value]);
    mountWith(onTopOpen, () => [onTop]);
    await nextTick();
    expect(onTop.hasAttribute('inert')).toBe(true);

    onTopOpen.value = true;
    await nextTick();
    expect(onTop.hasAttribute('inert')).toBe(false);

    beneathPart.value = document.querySelector('.second') as HTMLElement;
    await nextTick();
    expect(onTop.hasAttribute('inert')).toBe(false);
    expect(content.hasAttribute('inert')).toBe(true);

    onTopOpen.value = false;
    await nextTick();
    expect(onTop.hasAttribute('inert')).toBe(true);

    beneathOpen.value = false;
    await nextTick();
    expect(onTop.hasAttribute('inert')).toBe(false);
    expect(content.hasAttribute('inert')).toBe(false);
  });

  describe("the page's scroll", () => {
    it('is held while the modal is open and given back when it closes', async () => {
      const page = buildPage();
      const open = ref(false);
      mountWith(open, () => [page.scrim, page.panel]);
      await nextTick();
      expect(holdsStill()).toBe(false);

      open.value = true;
      await nextTick();
      expect(holdsStill()).toBe(true);

      open.value = false;
      await nextTick();
      expect(holdsStill()).toBe(false);
    });

    it('is given back when the view unmounts while the modal is still open', async () => {
      const page = buildPage();
      const wrapper = mountWith(ref(true), () => [page.scrim, page.panel]);
      await nextTick();
      expect(holdsStill()).toBe(true);

      wrapper.unmount();
      expect(holdsStill()).toBe(false);
    });

    it('is held once however often the modal walks again, so one close gives it back', async () => {
      const page = buildPage();
      const open = ref(true);
      const part = ref<HTMLElement>(page.panel);
      mountWith(open, () => [page.scrim, part.value]);
      await nextTick();

      part.value = document.querySelector('#close') as HTMLElement;
      await nextTick();
      part.value = page.panel;
      await nextTick();
      expect(holdsStill()).toBe(true);

      open.value = false;
      await nextTick();
      expect(holdsStill()).toBe(false);
    });

    it('stays held until the last of two modals open at once has closed, in either order', async () => {
      for (const firstToClose of ['beneath', 'onTop'] as const) {
        const page = buildPage();
        const beneath = ref(true);
        const onTop = ref(true);
        mountWith(beneath, () => [page.scrim, page.panel]);
        mountWith(onTop, () => [page.panel]);
        await nextTick();
        expect(holdsStill()).toBe(true);

        (firstToClose === 'beneath' ? beneath : onTop).value = false;
        await nextTick();
        expect(holdsStill(), `with ${firstToClose} closed first`).toBe(true);

        (firstToClose === 'beneath' ? onTop : beneath).value = false;
        await nextTick();
        expect(holdsStill(), `with both closed, ${firstToClose} first`).toBe(false);
      }
    });

    it('is given back, with the marks, when an open modal walks again and finds no part', async () => {
      const page = buildPage();
      const part = ref<HTMLElement | null>(page.panel);
      mountWith(ref(true), () => [part.value]);
      await nextTick();
      expect(holdsStill()).toBe(true);

      part.value = null;
      await nextTick();
      expect(holdsStill()).toBe(false);
      expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    });

    it('is not held by a modal open with nothing on the page to be', async () => {
      mountWith(ref(true), () => [null]);
      await nextTick();
      expect(holdsStill()).toBe(false);
    });

    it('leaves a class something else put on the page as it found it', async () => {
      const page = buildPage();
      document.documentElement.classList.add('fills-the-window');
      const open = ref(true);
      mountWith(open, () => [page.scrim, page.panel]);
      await nextTick();
      open.value = false;
      await nextTick();

      expect(document.documentElement.classList.contains('fills-the-window')).toBe(true);
      document.documentElement.classList.remove('fills-the-window');
    });
  });

  it('ignores a part that is not an element, rather than marking the modal itself', async () => {
    const page = buildPage();
    const notAnElement = document.createComment('a fragment root') as unknown as HTMLElement;
    const open = ref(false);
    mountWith(open, () => [notAnElement, page.panel]);

    open.value = true;
    await nextTick();

    expect(page.panel.hasAttribute('inert')).toBe(false);
    expect(page.content.hasAttribute('inert')).toBe(true);
  });

  it('leaves an element that was already inert exactly as it found it', async () => {
    const page = buildPage();
    page.content.setAttribute('inert', '');
    const open = ref(false);
    mountWith(open, () => [page.scrim, page.panel]);

    open.value = true;
    await nextTick();
    open.value = false;
    await nextTick();

    expect(page.content.hasAttribute('inert')).toBe(true);
  });
});
