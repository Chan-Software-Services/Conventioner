// @vitest-environment happy-dom
/**
 * Your account (T874): who is signed in, the organizations they belong to and their role in each,
 * Sign out, the way to the password change, and Delete account, which asks first and is refused
 * while the account owns an organization or is the Owner of a market.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { AxiosError } from 'axios';
import { ref } from 'vue';

const deleteAccount = vi.fn();
const fetchOrganizations = vi.fn();
const fetchMarkets = vi.fn();
const signOut = vi.fn();
vi.mock('@/utils/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/organizations')>()),
  fetchOrganizations: () => fetchOrganizations(),
}));
vi.mock('@/utils/market', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/market')>()),
  fetchMarkets: () => fetchMarkets(),
}));
vi.mock('@/utils/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/account')>()),
  deleteAccount: (email: string) => deleteAccount(email),
}));
vi.mock('@/utils/sessionEnded', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/sessionEnded')>()),
  signOut: (router: unknown) => signOut(router),
}));

import router, { requireSignIn } from '@/router';
import { loginAddress } from '@/utils/signInNext';
import { SERVER_FAULT_MESSAGE } from '@/utils/api';
import { ownedMarkets, ownershipRefusal } from '@/utils/account';
import { fitsAPhone } from '@/utils/fitsAPhone';
import { currentPlace } from '@/utils/currentPlace';
import AccountView from '@/views/AccountView.vue';
import type { Market } from '@/assets/types/datatypes';
import { loadedRoute } from './support/loadedRoute';

const ADDRESS = 'e2e@example.com';
const ORGS = [
  { id: 'org-1', name: 'Harbour Makers Collective', userRole: 'owner', marketCount: 2 },
  { id: 'org-2', name: 'Night Market Crew', userRole: 'member', marketCount: 0 },
];

function refusal(status: number, data: unknown) {
  return Object.assign(new AxiosError('refused'), { response: { status, data } });
}

async function mountPage() {
  const wrapper = mount(AccountView, {
    attachTo: document.body,
    global: { plugins: [router], provide: { user: ref(ADDRESS) } },
  });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

const body = (testid: string) => document.body.querySelector(`[data-testid="${testid}"]`);
const press = async (testid: string) => {
  (body(testid) as HTMLElement).click();
  await flushPromises();
};

afterEach(() => {
  for (const mock of [deleteAccount, fetchOrganizations, fetchMarkets, signOut]) mock.mockReset();
  document.body.innerHTML = '';
});

describe('Your account, what it shows', () => {
  it('names the signed-in address and each organization with the role in it', async () => {
    fetchOrganizations.mockResolvedValue(ORGS);
    const page = await mountPage();

    expect(page.get('h1').text()).toBe('Your account');
    expect(page.get('[data-testid="account-email"]').text()).toBe(ADDRESS);
    const rows = page.findAll('[data-testid="account-organization"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain('Harbour Makers Collective');
    expect(rows[0]!.text()).toContain('Owner');
    expect(rows[1]!.text()).toContain('Night Market Crew');
    expect(rows[1]!.text()).toContain('Member');
  });

  it('says it is reading while the organizations are out', async () => {
    let resolve!: (value: unknown[]) => void;
    fetchOrganizations.mockReturnValue(new Promise((yes) => (resolve = yes)));
    const page = await mountPage();
    expect(page.get('[data-testid="account-organizations"]').text()).toContain('Loading');

    resolve(ORGS);
    await flushPromises();
    expect(page.findAll('[data-testid="account-organization"]')).toHaveLength(2);
  });

  it('says so when the account belongs to no organization', async () => {
    fetchOrganizations.mockResolvedValue([]);
    const page = await mountPage();

    expect(page.get('[data-testid="account-organizations"]').text()).toContain(
      'You are not in any organization.',
    );
    expect(page.findAll('[data-testid="account-organization"]')).toHaveLength(0);
  });

  it('offers a retry after a failed read, and lists once it works', async () => {
    fetchOrganizations.mockRejectedValueOnce(refusal(500, {})).mockResolvedValue(ORGS);
    const page = await mountPage();

    expect(page.text()).toContain(SERVER_FAULT_MESSAGE);
    await page.get('[data-testid="account-retry"]').trigger('click');
    await flushPromises();
    expect(page.findAll('[data-testid="account-organization"]')).toHaveLength(2);
  });
});

describe('Your account, Sign out and the password change', () => {
  it('signs out as the menu does', async () => {
    fetchOrganizations.mockResolvedValue(ORGS);
    const page = await mountPage();

    await page.get('[data-testid="account-sign-out"]').trigger('click');

    expect(signOut).toHaveBeenCalledWith(router);
  });

  it('leads to the existing password-reset request page', async () => {
    fetchOrganizations.mockResolvedValue(ORGS);
    const page = await mountPage();

    expect(page.get('[data-testid="account-change-password"]').attributes('href')).toBe(
      '/reset-password-request',
    );
  });
});

describe('Your account, Delete account', () => {
  async function open(): Promise<Page> {
    fetchOrganizations.mockResolvedValue(ORGS);
    const page = await mountPage();
    await page.get('[data-testid="account-delete-button"]').trigger('click');
    await flushPromises();
    return page;
  }

  it('asks first, naming the address and saying it cannot be undone', async () => {
    await open();

    const dialog = body('account-delete-dialog')!;
    expect(dialog.textContent).toContain('cannot be undone');
    expect(body('account-delete-window')!.getAttribute('aria-label')).toBe(`Delete ${ADDRESS}?`);
    expect(body('account-delete-confirm')!.textContent).toContain('Delete account');
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('opens on Cancel, never on the delete', async () => {
    await open();

    expect(document.activeElement).toBe(body('account-delete-cancel-button'));
  });

  it('sends nothing when it is cancelled', async () => {
    await open();
    await press('account-delete-cancel-button');

    expect(body('account-delete-window')).toBeNull();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes the signed-in address, then signs out', async () => {
    deleteAccount.mockResolvedValue(undefined);
    await open();

    await press('account-delete-confirm');

    expect(deleteAccount).toHaveBeenCalledWith(ADDRESS);
    expect(signOut).toHaveBeenCalledWith(router);
  });

  it('holds while it deletes: a second press sends nothing more', async () => {
    let resolve!: () => void;
    deleteAccount.mockReturnValue(new Promise<void>((yes) => (resolve = yes)));
    await open();

    await press('account-delete-confirm');
    await press('account-delete-confirm');

    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect((body('account-delete-confirm') as HTMLButtonElement).disabled).toBe(true);
    resolve();
    await flushPromises();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('says a failure in the dialog and stays signed in', async () => {
    deleteAccount.mockRejectedValue(refusal(500, {}));
    await open();

    await press('account-delete-confirm');

    expect(body('account-delete-window')).not.toBeNull();
    expect(body('account-delete-window')!.textContent).toContain(SERVER_FAULT_MESSAGE);
    expect(signOut).not.toHaveBeenCalled();
  });

  describe('refused, the account owning organizations and markets', () => {
    const MARKET = (id: string, name: string) => ({ id, name }) as Market;

    async function refused() {
      deleteAccount.mockRejectedValue(
        refusal(409, {
          msg: 'Transfer ownership of Harbour Makers Collective before deleting this account.',
          ownedOrganizations: ['Harbour Makers Collective'],
          ownedMarkets: ['Spring Fair', 'Twin Fair', 'Gone Fair'],
        }),
      );
      fetchMarkets.mockResolvedValue([
        MARKET('m-1', 'Spring Fair'),
        MARKET('m-2', 'Twin Fair'),
        MARKET('m-3', 'Twin Fair'),
      ]);
      await open();
      await press('account-delete-confirm');
    }

    it('names the organizations, linking to Organizations, and deletes nothing', async () => {
      await refused();

      const reason = body('account-delete-refused')!;
      expect(reason.textContent).toContain('Harbour Makers Collective');
      const link = reason.querySelector('a[href="/organizations"]');
      expect(link).not.toBeNull();
      expect(signOut).not.toHaveBeenCalled();
    });

    it('names each market, linking to it where its name settles which', async () => {
      await refused();

      const reason = body('account-delete-refused')!;
      expect(reason.querySelector('a[href="/markets/m-1"]')?.textContent).toBe('Spring Fair');
      // Two markets share a name, and a name that may mean either links to neither.
      expect(reason.textContent).toContain('Twin Fair');
      expect(reason.querySelector('a[href="/markets/m-2"]')).toBeNull();
      expect(reason.querySelector('a[href="/markets/m-3"]')).toBeNull();
      expect(reason.textContent).toContain('Gone Fair');
    });

    it('takes the confirm away, leaving Close, and opens again as a question', async () => {
      await refused();

      expect(body('account-delete-confirm')).toBeNull();
      await press('account-delete-close');
      expect(body('account-delete-window')).toBeNull();

      await press('account-delete-button');
      expect(body('account-delete-refused')).toBeNull();
      expect(body('account-delete-confirm')).not.toBeNull();
    });

    it('still names what stands in the way when the markets cannot be read', async () => {
      deleteAccount.mockRejectedValue(
        refusal(409, { msg: 'x', ownedOrganizations: [], ownedMarkets: ['Spring Fair'] }),
      );
      fetchMarkets.mockRejectedValue(refusal(500, {}));
      await open();
      await press('account-delete-confirm');

      const reason = body('account-delete-refused')!;
      expect(reason.textContent).toContain('Spring Fair');
      expect(reason.querySelector('a[href^="/markets/"]')).toBeNull();
    });
  });
});

describe('the refusal as the page reads it', () => {
  it('is a 409, and only a 409, with the names it carries', () => {
    expect(
      ownershipRefusal(refusal(409, { ownedOrganizations: ['A'], ownedMarkets: ['B', 'C'] })),
    ).toEqual({ organizations: ['A'], markets: ['B', 'C'] });
    expect(ownershipRefusal(refusal(409, { msg: 'x' }))).toEqual({
      organizations: [],
      markets: [],
    });
    expect(ownershipRefusal(refusal(500, { ownedMarkets: ['B'] }))).toBeNull();
    expect(ownershipRefusal(new Error('offline'))).toBeNull();
  });

  it('links a market only where its name is its own', () => {
    const named = (id: string, name: string) => ({ id, name }) as Market;
    expect(
      ownedMarkets(['A', 'B', 'C'], [named('1', 'A'), named('2', 'B'), named('3', 'B')]),
    ).toEqual([
      { name: 'A', id: '1' },
      { name: 'B', id: null },
      { name: 'C', id: null },
    ]);
  });
});

describe('Your account, its address', () => {
  it('is /account, signed in only, and fits a phone', () => {
    expect(router.resolve('/account').name).toBe('account');
    expect(fitsAPhone(loadedRoute(router, '/account'))).toBe(true);
    const guard = requireSignIn as (to: unknown, from: unknown) => unknown;
    expect(guard(router.resolve('/account'), router.resolve('/'))).toEqual(
      loginAddress('/account'),
    );
  });

  it('makes neither Markets nor Organizations current', () => {
    expect(currentPlace(loadedRoute(router, '/account'))).toBeNull();
  });
});
