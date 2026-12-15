// @vitest-environment happy-dom
/**
 * The Approvals page (T832): the site admin's list of every organization, each approved or revoked
 * in its own row, and the approval links that let a club approve its own organization.
 * Approve asks nothing; Revoke and Withdraw ask first; every write is held while it sends and sent
 * once for two presses; a link's address is shown once, when it is made.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { createMemoryHistory, createRouter } from 'vue-router';
import ApprovalsView from '@/views/ApprovalsView.vue';
import { api } from '@/utils/api';

const FORBIDDEN = "Only Conventioner's site admin does this.";

function org(overrides: Record<string, unknown> = {}) {
  return {
    id: 'org-1',
    name: 'Riverside Makers',
    ownerEmail: 'owner@example.com',
    marketCount: 2,
    approved: false,
    approvedAt: null,
    approvedVia: null,
    approvedBy: null,
    ...overrides,
  };
}

const LINK = { id: 'link-1', madeAt: '2026-11-21T07:20:00Z', endsAt: '2026-11-28T07:20:00Z' };

function refused(status: number, error: string) {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = {
    status,
    data: { error },
    statusText: '',
    headers: {},
    config,
  } as AxiosResponse;
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, {}, response);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let wrapper: VueWrapper | undefined;
let organizations: ReturnType<typeof org>[];
let links: (typeof LINK)[];
let get: ReturnType<typeof vi.spyOn>;

/** The page, mounted with the server answering the two reads. */
async function open() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/organizations/approvals', name: 'approvals', component: ApprovalsView }],
  });
  await router.push('/organizations/approvals');
  await router.isReady();
  wrapper = mount(ApprovalsView, { attachTo: document.body, global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}

const byId = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement;
const all = (id: string) =>
  [...document.body.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const press = async (id: string) => {
  byId(id).click();
  await flushPromises();
};

beforeEach(() => {
  organizations = [org()];
  links = [];
  get = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/site-admin/organizations') return { data: { organizations } };
    if (url === '/site-admin/approval-links') return { data: { links } };
    throw new Error(`unexpected GET ${url}`);
  });
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('the organizations', () => {
  it('lists each with its owner, its markets and whether it is approved, and how', async () => {
    organizations = [
      org(),
      org({
        id: 'org-2',
        name: 'Harbour Collective',
        ownerEmail: 'harbour@example.com',
        marketCount: 1,
        approved: true,
        approvedVia: 'link',
      }),
    ];
    await open();

    expect(all('approval-name').map((n) => n.textContent)).toEqual([
      'Riverside Makers',
      'Harbour Collective',
    ]);
    expect(all('approval-markets').map((n) => n.textContent)).toEqual(['2 markets', '1 market']);
    expect(all('approval-state').map((n) => n.textContent?.trim())).toEqual([
      'Not approved',
      'Approved by link',
    ]);
    expect(all('approval-approve')).toHaveLength(1);
    expect(all('approval-revoke')).toHaveLength(1);
    expect(byId('approval-approve').getAttribute('aria-label')).toBe('Approve Riverside Makers');
    expect(byId('approval-revoke').getAttribute('aria-label')).toBe('Revoke Harbour Collective');
  });

  it("says 'by you' only to the admin who approved, and names that admin to another", async () => {
    organizations = [
      org({ approved: true, approvedVia: 'site_admin', approvedBy: 'Me@Example.com' }),
      org({
        id: 'org-2',
        name: 'Harbour Collective',
        approved: true,
        approvedVia: 'site_admin',
        approvedBy: 'other-admin@example.com',
      }),
    ];
    localStorage.setItem('user', JSON.stringify('me@example.com'));
    await open();

    expect(all('approval-state').map((n) => n.textContent?.trim())).toEqual([
      'Approved by you',
      'Approved by other-admin@example.com',
    ]);
  });

  it('finds by name or owner address only past twelve rows', async () => {
    organizations = [org()];
    await open();
    expect(byId('approvals-list-find')).toBeNull();
    wrapper!.unmount();

    organizations = Array.from({ length: 13 }, (_, i) =>
      org({
        id: `org-${i}`,
        name: `Club ${i}`,
        ownerEmail: i === 7 ? 'finder@example.com' : `owner${i}@example.com`,
      }),
    );
    await open();
    const find = byId('approvals-list-find') as HTMLInputElement;
    expect(find).not.toBeNull();

    find.value = 'finder@';
    find.dispatchEvent(new Event('input'));
    await flushPromises();
    expect(all('approval-name').map((n) => n.textContent)).toEqual(['Club 7']);

    find.value = 'club 12';
    find.dispatchEvent(new Event('input'));
    await flushPromises();
    expect(all('approval-name').map((n) => n.textContent)).toEqual(['Club 12']);
  });

  it('shows fifty rows at a time', async () => {
    organizations = Array.from({ length: 60 }, (_, i) =>
      org({ id: `org-${i}`, name: `Club ${i}` }),
    );
    await open();
    expect(all('approval-name')).toHaveLength(50);
    expect(byId('approvals-list-more')).not.toBeNull();
  });

  it('says the server sentence in the failed-read state when the reader is not the site admin', async () => {
    get.mockImplementation(async () => {
      throw refused(403, FORBIDDEN);
    });
    await open();

    expect(byId('approvals-list-read-failed').textContent).toContain(FORBIDDEN);
    expect(all('approval-row')).toHaveLength(0);
    expect(byId('approval-link-make')).toBeNull();
  });
});

describe('Approve', () => {
  it('asks nothing, writes once, and reads the list again', async () => {
    const put = vi.spyOn(api, 'put').mockImplementation(async () => {
      organizations = [
        org({ approved: true, approvedVia: 'site_admin', approvedBy: 'admin@example.com' }),
      ];
      return { data: org({ approved: true }) };
    });
    await open();

    localStorage.setItem('user', JSON.stringify('admin@example.com'));
    await press('approval-approve');

    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith('/site-admin/organizations/org-1/approval');
    expect(byId('approval-state').textContent?.trim()).toBe('Approved by you');
    expect(byId('approval-approve')).toBeNull();
  });

  it('is sent once for two presses', async () => {
    const sending = deferred<{ data: unknown }>();
    const put = vi.spyOn(api, 'put').mockReturnValue(sending.promise as never);
    await open();

    byId('approval-approve').click();
    byId('approval-approve').click();
    await flushPromises();

    expect(put).toHaveBeenCalledTimes(1);
    expect(byId('approval-approve').hasAttribute('disabled')).toBe(true);
    sending.resolve({ data: org({ approved: true }) });
    await flushPromises();
  });

  it('says a refusal in the row it was about, and reads the list again', async () => {
    vi.spyOn(api, 'put').mockRejectedValue(refused(404, 'Organization not found'));
    organizations = [org()];
    await open();
    const reads = get.mock.calls.length;

    await press('approval-approve');

    expect(byId('approval-row-error').textContent).toContain('Organization not found');
    expect(get.mock.calls.length).toBeGreaterThan(reads);
  });
});

describe('Revoke', () => {
  beforeEach(() => {
    organizations = [org({ approved: true, approvedVia: 'site_admin' })];
  });

  it('asks first, in a destructive dialog that opens on Cancel and writes nothing', async () => {
    const del = vi.spyOn(api, 'delete');
    await open();

    await press('approval-revoke');

    expect(byId('revoke-approval-window')).not.toBeNull();
    expect(byId('revoke-approval-window').textContent).toContain(
      "Revoke Riverside Makers's approval?",
    );
    expect(byId('revoke-approval-window').textContent).toContain(
      'It can no longer create markets. Its markets go on as they are.',
    );
    expect(document.activeElement).toBe(byId('revoke-approval-cancel-button'));
    expect(del).not.toHaveBeenCalled();

    await press('revoke-approval-cancel-button');
    expect(byId('revoke-approval-window')).toBeNull();
    expect(del).not.toHaveBeenCalled();
  });

  it('writes once for two presses of Revoke, then reads the list again', async () => {
    const sending = deferred<{ data: unknown }>();
    const del = vi.spyOn(api, 'delete').mockReturnValue(sending.promise as never);
    await open();
    await press('approval-revoke');

    byId('revoke-approval-submit-button').click();
    byId('revoke-approval-submit-button').click();
    await flushPromises();
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith('/site-admin/organizations/org-1/approval');

    organizations = [org()];
    sending.resolve({ data: org() });
    await flushPromises();

    expect(byId('revoke-approval-window')).toBeNull();
    expect(byId('approval-state').textContent?.trim()).toBe('Not approved');
  });

  it('says a refusal in the dialog and keeps it open', async () => {
    vi.spyOn(api, 'delete').mockRejectedValue(refused(403, FORBIDDEN));
    await open();
    await press('approval-revoke');

    await press('revoke-approval-submit-button');

    expect(byId('revoke-approval-error').textContent).toContain(FORBIDDEN);
    expect(byId('revoke-approval-window')).not.toBeNull();
  });
});

describe('Make an approval link', () => {
  const made = {
    id: 'link-9',
    url: 'https://conventioner.example/organizations/approval#abc123',
    endsAt: '2026-11-28T07:20:00Z',
  };

  it('shows the address once, with Copy and the sentence, and keeps it nowhere after', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async () => {
      links = [LINK];
      return { data: { link: made } };
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();

    await press('approval-link-make');

    expect(post).toHaveBeenCalledWith('/site-admin/approval-links');
    expect((byId('approval-link-url') as HTMLInputElement).value).toBe(made.url);
    expect(byId('approval-link-sentence').textContent).toContain(
      'Anyone with this link can approve one of their organizations, once, until',
    );
    expect(byId('approval-link-sentence').textContent).toContain('It is shown only now.');

    await press('approval-link-copy');
    expect(writeText).toHaveBeenCalledWith(made.url);
    expect(byId('approval-link-copy').textContent?.trim()).toBe('Copied');

    await press('approval-link-made-done');
    expect(byId('approval-link-url')).toBeNull();
    expect(document.body.textContent).not.toContain('abc123');
    // The waiting link is listed, without its address.
    expect(all('approval-link-row')).toHaveLength(1);
  });

  it('is sent once for two presses', async () => {
    const sending = deferred<{ data: unknown }>();
    const post = vi.spyOn(api, 'post').mockReturnValue(sending.promise as never);
    await open();

    byId('approval-link-make').click();
    byId('approval-link-make').click();
    await flushPromises();

    expect(post).toHaveBeenCalledTimes(1);
    expect(byId('approval-link-make').hasAttribute('disabled')).toBe(true);
    sending.resolve({ data: { link: made } });
    await flushPromises();
  });

  it('says a refusal under the button', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(refused(403, FORBIDDEN));
    await open();

    await press('approval-link-make');

    expect(byId('approval-link-error').textContent).toContain(FORBIDDEN);
    expect(byId('approval-link-url')).toBeNull();
  });
});

describe('the waiting links', () => {
  it('says when none wait', async () => {
    await open();
    expect(byId('approval-links-none').textContent).toContain('No approval links are waiting.');
  });

  it('lists each with when it was made and when it ends', async () => {
    links = [LINK];
    await open();

    expect(all('approval-link-row')).toHaveLength(1);
    expect(byId('approval-link-when').textContent).toMatch(/Made .*, ends /);
  });

  it('asks before Withdraw, writes once for two presses, and reads the list again', async () => {
    links = [LINK];
    const sending = deferred<{ data: unknown }>();
    const del = vi.spyOn(api, 'delete').mockReturnValue(sending.promise as never);
    await open();

    await press('approval-link-withdraw');
    expect(byId('withdraw-link-window')).not.toBeNull();
    expect(document.activeElement).toBe(byId('withdraw-link-cancel-button'));
    expect(del).not.toHaveBeenCalled();

    byId('withdraw-link-submit-button').click();
    byId('withdraw-link-submit-button').click();
    await flushPromises();
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith('/site-admin/approval-links/link-1');

    links = [];
    sending.resolve({ data: { message: 'ok' } });
    await flushPromises();

    expect(byId('withdraw-link-window')).toBeNull();
    expect(byId('approval-links-none')).not.toBeNull();
  });

  it('says a failed read of them, with a retry that reads them again', async () => {
    let failing = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/site-admin/organizations') return { data: { organizations } };
      if (failing) throw refused(500, 'Could not read the approval links.');
      return { data: { links: [LINK] } };
    });
    await open();

    expect(byId('approval-links-read-failed')).not.toBeNull();
    failing = false;
    await press('approval-links-retry');

    expect(byId('approval-links-read-failed')).toBeNull();
    expect(all('approval-link-row')).toHaveLength(1);
  });
});
