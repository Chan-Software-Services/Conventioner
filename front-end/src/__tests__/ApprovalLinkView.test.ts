// @vitest-environment happy-dom
/**
 * The approval link's page (T832): a club opens `/organizations/approval#<token>`, signs in, picks
 * one of its organizations (or "A new organization") and approves it, once.
 * The token is a secret that approves: the page moves it out of the address at once, sends it only
 * in a POST body, keeps it through a refusal, and drops it when the link is used or has ended.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import ApprovalLinkView from '@/views/ApprovalLinkView.vue';
import { api } from '@/utils/api';

const TOKEN = 'secret-token-1';
const TOKEN_KEY = 'conventioner.approvalLinkToken';
const ENDED = 'This approval link has been used, has run out, or was withdrawn. Ask for a new one.';

function failed(status: number, data: Record<string, unknown>) {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = { status, data, statusText: '', headers: {}, config } as AxiosResponse;
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, {}, response);
}

const ended = () => failed(404, { error: ENDED, code: 'approval_link_ended' });

let wrapper: VueWrapper | undefined;
let router: Router;

function signIn() {
  localStorage.setItem('user', JSON.stringify({ email: 'owner@example.com' }));
}

/** The page at an address, as the router opens it. */
async function open(address = `/organizations/approval#${TOKEN}`) {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/organizations/approval', name: 'approval-link', component: ApprovalLinkView },
      { path: '/markets', name: 'markets', component: { template: '<div />' } },
      { path: '/login', name: 'login', component: { template: '<div />' } },
    ],
  });
  await router.push(address);
  await router.isReady();
  wrapper = mount(ApprovalLinkView, { attachTo: document.body, global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}

const byId = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement;
const text = (id: string) => byId(id)?.textContent?.replace(/\s+/g, ' ').trim();

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('the token', () => {
  it('leaves the address at once, into session storage, and is never in a URL', async () => {
    signIn();
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { organizations: [] } });
    const get = vi.spyOn(api, 'get');

    await open();

    expect(router.currentRoute.value.fullPath).toBe('/organizations/approval');
    expect(router.currentRoute.value.hash).toBe('');
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe(TOKEN);
    expect(post).toHaveBeenCalledWith('/approval-links/read', { token: TOKEN });
    expect(get).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it('is found again after a refresh, from session storage', async () => {
    signIn();
    sessionStorage.setItem(TOKEN_KEY, TOKEN);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { organizations: [] } });

    await open('/organizations/approval');

    expect(post).toHaveBeenCalledWith('/approval-links/read', { token: TOKEN });
    expect(byId('approval-link-form')).not.toBeNull();
  });

  it('takes a second link opened in the same tab, which is only a change of the address fragment', async () => {
    signIn();
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(ended());
    post.mockResolvedValue({ data: { organizations: [] } });

    await open();
    expect(text('approval-link-ended')).toBe(ENDED);

    await router.push('/organizations/approval#secret-token-2');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/organizations/approval');
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe('secret-token-2');
    expect(post).toHaveBeenLastCalledWith('/approval-links/read', { token: 'secret-token-2' });
    expect(byId('approval-link-ended')).toBeNull();
    expect(byId('approval-link-form')).not.toBeNull();
  });

  it('says to open the link when there is none, and reads nothing', async () => {
    signIn();
    const post = vi.spyOn(api, 'post');

    await open('/organizations/approval');

    expect(text('approval-link-no-token')).toBe('Open the approval link you were sent.');
    expect(post).not.toHaveBeenCalled();
  });
});

describe('signed out', () => {
  it('says to sign in, with this page as the sign-in next, and the token out of every address', async () => {
    const post = vi.spyOn(api, 'post');

    await open();

    expect(text('approval-link-signed-out')).toBe(
      'Sign in, or create an account, to use this approval link.',
    );
    expect(wrapper!.text()).toContain('After creating an account, open the link again.');
    const href = byId('approval-link-sign-in').getAttribute('href')!;
    expect(href).toBe('/login?next=/organizations/approval');
    expect(href).not.toContain(TOKEN);
    expect(post).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe(TOKEN);
  });

  it('is also what a 401 on reading the link means: the session ended', async () => {
    signIn();
    vi.spyOn(api, 'post').mockRejectedValue(failed(401, { error: 'Not signed in' }));

    await open();

    expect(byId('approval-link-signed-out')).not.toBeNull();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe(TOKEN);
  });
});

describe('choosing', () => {
  const organizations = [
    { id: 'org-1', name: 'Riverside Makers' },
    { id: 'org-2', name: 'Harbour Collective' },
  ];

  beforeEach(() => {
    signIn();
  });

  it('lists the eligible organizations and "A new organization", with Approve held until chosen', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { organizations } });
    await open();

    expect(byId('approval-link-choice-org-1').parentElement!.textContent).toContain(
      'Riverside Makers',
    );
    expect(byId('approval-link-choice-org-2').parentElement!.textContent).toContain(
      'Harbour Collective',
    );
    expect(byId('approval-link-choice-new').parentElement!.textContent).toContain(
      'A new organization',
    );
    expect(byId('approval-link-approve').hasAttribute('disabled')).toBe(true);
    expect(byId('approval-link-name')).toBeNull();

    await byId('approval-link-choice-org-2').click();
    await flushPromises();
    expect(byId('approval-link-approve').hasAttribute('disabled')).toBe(false);
  });

  it('chooses "A new organization" when there is none to list, and asks for its name', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { organizations: [] } });
    await open();

    expect((byId('approval-link-choice-new') as HTMLInputElement).checked).toBe(true);
    expect(byId('approval-link-name')).not.toBeNull();
    expect(byId('approval-link-approve').hasAttribute('disabled')).toBe(true);
  });

  it('finishes a claim a reload found unfinished: its one organization, chosen, with no "A new organization"', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/approval-links/read') {
        return { data: { organizations: [organizations[0]], resuming: true } };
      }
      return { data: { organization: organizations[0] } };
    });
    await open();

    expect(byId('approval-link-choice-org-1').parentElement!.textContent).toContain(
      'Riverside Makers',
    );
    expect((byId('approval-link-choice-org-1') as HTMLInputElement).checked).toBe(true);
    expect(byId('approval-link-choice-new')).toBeNull();
    expect(byId('approval-link-approve').hasAttribute('disabled')).toBe(false);

    (byId('approval-link-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(post).toHaveBeenLastCalledWith('/approval-links/redeem', {
      token: TOKEN,
      organizationId: 'org-1',
    });
    expect(text('approval-link-done')).toBe('Riverside Makers can now create markets.');
  });

  it('finishes a claim whose new organization was not made: the name is asked for again', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { organizations: [], resuming: true } });
    await open();

    expect((byId('approval-link-choice-new') as HTMLInputElement).checked).toBe(true);
    expect(byId('approval-link-name')).not.toBeNull();
  });

  it('approves the chosen organization, once for two presses, and says it can create markets', async () => {
    let release!: (value: unknown) => void;
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/approval-links/read') return { data: { organizations } };
      return new Promise((resolve) => (release = resolve)) as never;
    });
    await open();
    byId('approval-link-choice-org-1').click();
    await flushPromises();

    const form = byId('approval-link-form') as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
    await flushPromises();

    const redeems = post.mock.calls.filter(([url]) => url === '/approval-links/redeem');
    expect(redeems).toEqual([
      ['/approval-links/redeem', { token: TOKEN, organizationId: 'org-1' }],
    ]);

    release({ data: { organization: { id: 'org-1', name: 'Riverside Makers' } } });
    await flushPromises();

    expect(text('approval-link-done')).toBe('Riverside Makers can now create markets.');
    expect(byId('approval-link-markets').getAttribute('href')).toBe('/markets');
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('approves a new organization by its trimmed name', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/approval-links/read') return { data: { organizations } };
      return { data: { organization: { id: 'org-9', name: 'Hilltop Crafts' } } };
    });
    await open();
    byId('approval-link-choice-new').click();
    await flushPromises();
    expect(byId('approval-link-approve').hasAttribute('disabled')).toBe(true);

    const name = byId('approval-link-name') as HTMLInputElement;
    name.value = '  Hilltop Crafts  ';
    name.dispatchEvent(new Event('input'));
    await flushPromises();
    (byId('approval-link-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(post).toHaveBeenLastCalledWith('/approval-links/redeem', {
      token: TOKEN,
      organizationName: 'Hilltop Crafts',
    });
    expect(text('approval-link-done')).toBe('Hilltop Crafts can now create markets.');
  });

  it('says a refusal under the choice and keeps the token to try again', async () => {
    vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/approval-links/read') return { data: { organizations } };
      throw failed(409, { error: 'Riverside Makers can already create markets.' });
    });
    await open();
    byId('approval-link-choice-org-1').click();
    await flushPromises();

    (byId('approval-link-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(text('approval-link-refusal')).toBe('Riverside Makers can already create markets.');
    expect(byId('approval-link-form')).not.toBeNull();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe(TOKEN);

    // Changing the choice takes the refusal back to editing.
    byId('approval-link-choice-org-2').click();
    await flushPromises();
    expect(byId('approval-link-refusal')).toBeNull();
  });

  it('says a link that ended while choosing, and drops the token', async () => {
    vi.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/approval-links/read') return { data: { organizations } };
      throw ended();
    });
    await open();
    byId('approval-link-choice-org-1').click();
    await flushPromises();

    (byId('approval-link-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(text('approval-link-ended')).toBe(ENDED);
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});

describe('reading the link', () => {
  beforeEach(() => {
    signIn();
  });

  it('says a link that has ended or been used, and drops the token', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(ended());

    await open();

    expect(text('approval-link-ended')).toBe(ENDED);
    expect(byId('approval-link-form')).toBeNull();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('says a failed read with a retry, and keeps the token', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce(failed(500, { error: 'Something went wrong.' }))
      .mockResolvedValue({ data: { organizations: [] } });

    await open();

    expect(byId('approval-link-read-failed')).not.toBeNull();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe(TOKEN);

    byId('approval-link-retry').click();
    await flushPromises();

    expect(post).toHaveBeenCalledTimes(2);
    expect(byId('approval-link-form')).not.toBeNull();
  });
});
