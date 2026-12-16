// @vitest-environment happy-dom
/**
 * Your account (T874 trial): the address the organizer is signed in as, each organization with their
 * role in it, and Delete account, which asks first, and when the server refuses because they still
 * own something, says what, with a link to each.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { AxiosError } from 'axios';
import { ref } from 'vue';

const fetchOrganizations = vi.fn();
vi.mock('@/utils/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/organizations')>()),
  fetchOrganizations: () => fetchOrganizations(),
}));
const fetchMarkets = vi.fn();
vi.mock('@/utils/market', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/market')>()),
  fetchMarkets: () => fetchMarkets(),
}));
const signOut = vi.fn();
vi.mock('@/utils/sessionEnded', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/sessionEnded')>()),
  signOut: (...args: unknown[]) => signOut(...args),
}));

import router from '@/router';
import { api } from '@/utils/api';
import AccountView from '@/views/AccountView.vue';

const ADDRESS = 'organizer@example.com';

function refusal(status: number, data: unknown) {
  return Object.assign(new AxiosError('refused'), { response: { status, data } });
}

async function mountPage() {
  await router.push('/account');
  const wrapper = mount(AccountView, {
    attachTo: document.body,
    global: { plugins: [router], provide: { user: ref(ADDRESS) } },
  });
  await flushPromises();
  return wrapper;
}

const byId = (testid: string) =>
  document.body.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const press = async (testid: string) => {
  byId(testid)!.click();
  await flushPromises();
};

beforeEach(() => {
  fetchOrganizations.mockResolvedValue([
    { id: 'o1', name: 'Harbour Makers', userRole: 'owner' },
    { id: 'o2', name: 'Night Market Co', userRole: 'member' },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  fetchOrganizations.mockReset();
  fetchMarkets.mockReset();
  signOut.mockReset();
  document.body.innerHTML = '';
});

describe('your account', () => {
  it('shows the address and each organization with the role held in it', async () => {
    await mountPage();

    expect(byId('account-email')!.textContent).toBe(ADDRESS);
    const rows = document.body.querySelectorAll('[data-testid="account-organization"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Harbour Makers');
    expect(rows[0]!.textContent).toContain('Owner');
    expect(rows[1]!.textContent).toContain('Member');
  });

  it('says so when the person belongs to no organization', async () => {
    fetchOrganizations.mockResolvedValue([]);
    await mountPage();
    expect(byId('account-organizations-empty')).not.toBeNull();
    expect(byId('account-organizations')).toBeNull();
  });

  it('says what failed to read, and Try again reads the organizations once more', async () => {
    fetchOrganizations.mockRejectedValueOnce(refusal(500, {}));
    await mountPage();
    expect(byId('account-organizations-read-failed')).not.toBeNull();

    await press('account-organizations-retry');
    expect(byId('account-organizations')).not.toBeNull();
  });

  it('signs out as the menu does', async () => {
    await mountPage();
    await press('account-sign-out');
    expect(signOut).toHaveBeenCalledWith(router);
  });

  it('leads the password change to the reset request page', async () => {
    await mountPage();
    expect(byId('account-change-password')!.getAttribute('href')).toBe('/reset-password-request');
  });
});

describe('deleting the account', () => {
  it('asks first, naming the address and that it cannot be undone, and deletes nothing yet', async () => {
    const post = vi.spyOn(api, 'post');
    await mountPage();
    await press('account-delete-button');

    const text = byId('account-delete-dialog')!.textContent ?? '';
    expect(text).toContain(ADDRESS);
    expect(text).toContain('cannot be undone');
    expect(post).not.toHaveBeenCalled();
  });

  it('cancelling closes it and sends nothing', async () => {
    const post = vi.spyOn(api, 'post');
    await mountPage();
    await press('account-delete-button');
    await press('account-delete-cancel-button');

    expect(byId('account-delete-window')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('on a 200 signs out', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    await mountPage();
    await press('account-delete-button');
    await press('account-delete-confirm');

    expect(post).toHaveBeenCalledWith('/delete-user', { email: ADDRESS });
    expect(signOut).toHaveBeenCalledWith(router);
  });

  it('on a 409 names what the person owns, linking each, and signs nothing out', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(
      refusal(409, {
        msg: 'x',
        ownedOrganizations: ['Harbour Makers'],
        ownedMarkets: ['Spring Fair'],
      }),
    );
    fetchMarkets.mockResolvedValue([{ id: 'm1', name: 'Spring Fair', roles: { me: 'owner' } }]);
    await mountPage();
    await press('account-delete-button');
    await press('account-delete-confirm');

    const refused = byId('account-delete-refused')!;
    expect(refused.textContent).toContain('Harbour Makers');
    expect(byId('account-delete-organizations-link')!.getAttribute('href')).toBe('/organizations');
    expect(byId('account-delete-market-link')!.getAttribute('href')).toBe('/markets/m1');
    expect(byId('account-delete-market-link')!.textContent).toBe('Open Spring Fair');
    expect(refused.textContent).toContain('Spring Fair');
    expect(byId('account-delete-confirm')).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('names a market without a link when the markets cannot be read', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(refusal(409, { ownedMarkets: ['Spring Fair'] }));
    fetchMarkets.mockRejectedValue(new Error('down'));
    await mountPage();
    await press('account-delete-button');
    await press('account-delete-confirm');

    expect(byId('account-delete-refused')!.textContent).toContain('Spring Fair');
    expect(byId('account-delete-market-link')).toBeNull();
  });

  it('says another failure in the dialog and keeps it open', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(refusal(500, {}));
    await mountPage();
    await press('account-delete-button');
    await press('account-delete-confirm');

    expect(byId('account-delete-error')).not.toBeNull();
    expect(byId('account-delete-confirm')).not.toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });
});
