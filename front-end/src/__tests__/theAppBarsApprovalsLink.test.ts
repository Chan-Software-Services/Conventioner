// @vitest-environment happy-dom
/**
 * The app bar's way to the Approvals page (T832): "Approvals" shows in the bar, and in the phone
 * sheet, only while the session probe said the signed-in address is Conventioner's site admin
 * (`siteAdmin`). The shell sets it from `/check-session` on its own probe, a sign-in sets it
 * before the next page opens (the sign-in page is public, so no probe ran there), and every
 * sign-out clears it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import axios from 'axios';
import { defineComponent, h, ref } from 'vue';
import router from '@/router';
import App from '@/App.vue';
import AppBar from '@/components/AppBar.vue';
import { forgetTheSession } from '@/utils/sessionEnded';
import LoginView from '@/views/LoginView.vue';
import { readSiteAdmin, siteAdmin } from '@/utils/siteAdmin';

const ADMIN = 'admin@example.com';

let wrapper: VueWrapper | undefined;

/** The bar alone, for the admin or not, on an organizer's page. */
async function barFor(isSiteAdmin: boolean) {
  localStorage.setItem('user', JSON.stringify({ email: ADMIN }));
  siteAdmin.value = isSiteAdmin;
  await router.push('/markets');
  wrapper = mount(defineComponent({ setup: () => () => h(AppBar) }), {
    global: { plugins: [router, createPinia()], provide: { user: ref(ADMIN) } },
  });
  await flushPromises();
  return wrapper;
}

const approvalsLinks = (root: VueWrapper) =>
  root.findAll('a').filter((a) => a.text().trim() === 'Approvals');

afterEach(async () => {
  wrapper?.unmount();
  wrapper = undefined;
  siteAdmin.value = false;
  vi.restoreAllMocks();
  localStorage.clear();
  await router.push('/login');
});

describe('the bar, for the site admin', () => {
  it('draws "Approvals" in the nav, to the Approvals page, after the other places', async () => {
    const bar = await barFor(true);

    const links = bar.findAll('nav.app-bar-links a').map((a) => a.text().trim());
    expect(links.at(-1)).toBe('Approvals');
    const link = approvalsLinks(bar)[0];
    expect(link.attributes('href')).toBe('/organizations/approvals');
  });

  it('draws it in the phone sheet too', async () => {
    const bar = await barFor(true);

    await bar.get('[data-testid="app-bar-menu-button"]').trigger('click');

    const sheet = bar.get('[data-testid="app-bar-sheet"]');
    const rows = sheet.findAll('nav a').map((a) => a.text().trim());
    expect(rows).toContain('Approvals');
    expect(
      sheet
        .findAll('nav a')
        .find((a) => a.text().trim() === 'Approvals')!
        .attributes('href'),
    ).toBe('/organizations/approvals');
  });

  it('marks it the current place on its page', async () => {
    await router.push('/markets');
    localStorage.setItem('user', JSON.stringify({ email: ADMIN }));
    siteAdmin.value = true;
    await router.push('/organizations/approvals');
    wrapper = mount(defineComponent({ setup: () => () => h(AppBar) }), {
      global: { plugins: [router, createPinia()], provide: { user: ref(ADMIN) } },
    });
    await flushPromises();

    expect(approvalsLinks(wrapper)[0].attributes('aria-current')).toBe('page');
  });
});

describe('the bar, for anyone else', () => {
  it('draws no "Approvals" in the nav or the phone sheet', async () => {
    const bar = await barFor(false);

    expect(approvalsLinks(bar)).toHaveLength(0);
    await bar.get('[data-testid="app-bar-menu-button"]').trigger('click');
    expect(approvalsLinks(bar)).toHaveLength(0);
  });
});

describe('the shell and siteAdmin', () => {
  let get: ReturnType<typeof vi.spyOn>;

  async function openTheShell(answer: { email: string; siteAdmin?: boolean } | Error) {
    get = vi.spyOn(axios, 'get').mockImplementation((async () => {
      if (answer instanceof Error) throw answer;
      return { status: 200, data: answer };
    }) as never);
    await router.push('/markets');
    wrapper = mount(App, {
      global: { plugins: [router, createPinia()], stubs: { AppBar: true, RouterView: true } },
    });
    await flushPromises();
  }

  beforeEach(() => {
    siteAdmin.value = false;
  });

  it("is set from the load's own probe when the answer says siteAdmin", async () => {
    localStorage.setItem('user', JSON.stringify(ADMIN));
    await openTheShell({ email: ADMIN, siteAdmin: true });

    expect(siteAdmin.value).toBe(true);
  });

  it('stays false when the answer says no, or says nothing', async () => {
    localStorage.setItem('user', JSON.stringify(ADMIN));
    await openTheShell({ email: ADMIN });

    expect(siteAdmin.value).toBe(false);
  });

  it('is asked of the probe by a sign-in, before the next page opens', async () => {
    await router.push('/login');
    const order: string[] = [];
    vi.spyOn(axios, 'get').mockImplementation((async () => {
      order.push('probe');
      return { status: 200, data: { email: ADMIN, siteAdmin: true } };
    }) as never);
    vi.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      data: { user_data: { email: ADMIN } },
    });
    router.beforeEach((to) => {
      if (to.path === '/markets') order.push('markets');
    });
    wrapper = mount(LoginView, { global: { plugins: [router] } });

    await wrapper.get('[data-testid="login-email-input"]').setValue(ADMIN);
    await wrapper.get('[data-testid="login-password-input"]').setValue('a password');
    await wrapper.get('[data-testid="login-form"]').trigger('submit');
    await flushPromises();

    expect(siteAdmin.value).toBe(true);
    expect(order).toEqual(['probe', 'markets']);
  });

  it('is false after a sign-in whose probe failed, with nothing said', async () => {
    siteAdmin.value = true;
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));

    await readSiteAdmin('');

    expect(siteAdmin.value).toBe(false);
  });

  it('is cleared when the user signs out', async () => {
    localStorage.setItem('user', JSON.stringify(ADMIN));
    await openTheShell({ email: ADMIN, siteAdmin: true });
    expect(siteAdmin.value).toBe(true);

    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: 'user' }));
    await flushPromises();

    expect(siteAdmin.value).toBe(false);
  });

  it('is cleared by every way the session ends', () => {
    siteAdmin.value = true;

    forgetTheSession();

    expect(siteAdmin.value).toBe(false);
  });
});
