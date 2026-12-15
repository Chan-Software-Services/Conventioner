// @vitest-environment happy-dom
/**
 * The Connected apps page (T847): every app connected to the signed-in organizer's account, each
 * with what it may do and when it was connected and last used, and Disconnect, which asks first.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { AxiosError } from 'axios';

const fetchConnectedApps = vi.fn();
const disconnectApp = vi.fn();
const fetchConnectorAddress = vi.fn();
vi.mock('@/utils/connectedApps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/connectedApps')>()),
  fetchConnectedApps: () => fetchConnectedApps(),
  disconnectApp: (id: string) => disconnectApp(id),
  fetchConnectorAddress: () => fetchConnectorAddress(),
}));

import router, { requireSignIn } from '@/router';
import { loginAddress } from '@/utils/signInNext';
import { SERVER_FAULT_MESSAGE } from '@/utils/api';
import ConnectedAppsView from '@/views/ConnectedAppsView.vue';

const CLAUDE = {
  id: 'conn-1',
  clientName: 'Claude',
  clientHost: 'claude.ai',
  scopes: ['markets:read'],
  connectedAt: '2026-12-08T12:00:00+00:00',
  lastUsedAt: '2026-12-10T12:00:00+00:00',
};
const CHATGPT = {
  id: 'conn-2',
  clientName: 'ChatGPT',
  clientHost: 'chatgpt.com',
  scopes: ['markets:read', 'markets:write'],
  connectedAt: '2026-12-01T12:00:00+00:00',
  lastUsedAt: null,
};

const OFF = 'Connected apps are not set up on this Conventioner.';

function refusal(status: number, data: unknown) {
  return Object.assign(new AxiosError('refused'), { response: { status, data } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

async function mountPage() {
  const wrapper = mount(ConnectedAppsView, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

const rows = (wrapper: Page) => wrapper.findAll('[data-testid="connected-app-row"]');
const dialog = () => document.body.querySelector('[data-testid="disconnect-app-window"]');
const press = async (testid: string) => {
  (document.body.querySelector(`[data-testid="${testid}"]`) as HTMLElement).click();
  await flushPromises();
};

afterEach(() => {
  fetchConnectedApps.mockReset();
  disconnectApp.mockReset();
  fetchConnectorAddress.mockReset();
  document.body.innerHTML = '';
});

describe('the Connected apps page, listing', () => {
  it('names each app, its host, what it may do and its dates', async () => {
    fetchConnectedApps.mockResolvedValue([CLAUDE, CHATGPT]);
    const page = await mountPage();

    expect(page.get('h1').text()).toBe('Connected apps');
    expect(rows(page)).toHaveLength(2);

    const first = rows(page)[0]!.text();
    expect(first).toContain('Claude');
    expect(first).toContain('claude.ai');
    expect(first).toContain('Reads your markets');
    expect(first).not.toContain('Reads and changes');
    expect(first).toContain('Connected 8 December 2026');
    expect(first).toContain('Last used 10 December 2026');

    const second = rows(page)[1]!.text();
    expect(second).toContain('ChatGPT');
    expect(second).toContain('chatgpt.com');
    expect(second).toContain('Reads and changes your markets');
    expect(second).toContain('Connected 1 December 2026');
    expect(second).toContain('Not used yet');
  });

  it('says it is reading while the list is out', async () => {
    const reading = deferred<unknown[]>();
    fetchConnectedApps.mockReturnValue(reading.promise);
    const page = await mountPage();
    expect(page.get('[data-testid="connected-apps-loading"]').text()).toContain('Loading');

    reading.resolve([CLAUDE]);
    await flushPromises();
    expect(rows(page)).toHaveLength(1);
  });

  it('says none are connected with the connector address, from the issuer', async () => {
    fetchConnectedApps.mockResolvedValue([]);
    fetchConnectorAddress.mockResolvedValue('https://api.conventioner.io/mcp');
    const page = await mountPage();

    expect(page.get('[data-testid="connected-apps-none"]').text()).toBe(
      'No apps are connected. Add Conventioner to Claude or ChatGPT with the address ' +
        'https://api.conventioner.io/mcp.',
    );
    expect(rows(page)).toHaveLength(0);
  });

  it('says none are connected without an address it could not read', async () => {
    fetchConnectedApps.mockResolvedValue([]);
    fetchConnectorAddress.mockRejectedValue(refusal(500, { error: 'no' }));
    const page = await mountPage();

    expect(page.get('[data-testid="connected-apps-none"]').text()).toBe('No apps are connected.');
  });

  it('says the connector is off when the server says it is not set up', async () => {
    fetchConnectedApps.mockRejectedValue(refusal(404, { error: OFF }));
    const page = await mountPage();

    expect(page.get('[data-testid="connected-apps-off"]').text()).toBe(OFF);
    expect(fetchConnectorAddress).not.toHaveBeenCalled();
    expect(page.find('[data-testid="connected-apps-none"]').exists()).toBe(false);
  });

  it('offers a retry after a failed read, and lists once it works', async () => {
    fetchConnectedApps.mockRejectedValueOnce(refusal(500, {})).mockResolvedValue([CLAUDE]);
    const page = await mountPage();

    expect(page.text()).toContain(SERVER_FAULT_MESSAGE);
    await page.get('[data-testid="connected-apps-retry"]').trigger('click');
    await flushPromises();
    expect(rows(page)).toHaveLength(1);
  });
});

describe('the Connected apps page, Disconnect', () => {
  async function openFor(index = 0) {
    fetchConnectedApps.mockResolvedValue([CLAUDE, CHATGPT]);
    const page = await mountPage();
    await rows(page)[index]!.get('[data-testid="connected-app-disconnect"]').trigger('click');
    await flushPromises();
    return page;
  }

  it('asks first, naming the app, with Disconnect and Cancel', async () => {
    await openFor(1);

    expect(dialog()).not.toBeNull();
    expect(document.body.textContent).toContain('Disconnect ChatGPT?');
    expect(document.body.textContent).toContain(
      'It loses access at once; connect it again from the app.',
    );
    expect(
      document.body.querySelector('[data-testid="disconnect-app-submit-button"]')?.textContent,
    ).toContain('Disconnect');
    expect(
      document.body.querySelector('[data-testid="disconnect-app-cancel-button"]')?.textContent,
    ).toContain('Cancel');
    expect(disconnectApp).not.toHaveBeenCalled();
  });

  it('sends nothing when it is cancelled', async () => {
    await openFor();
    await press('disconnect-app-cancel-button');

    expect(dialog()).toBeNull();
    expect(disconnectApp).not.toHaveBeenCalled();
  });

  it('disconnects the app, closes and reads the list again', async () => {
    disconnectApp.mockResolvedValue(undefined);
    const page = await openFor(0);
    fetchConnectedApps.mockResolvedValue([CHATGPT]);

    await press('disconnect-app-submit-button');

    expect(disconnectApp).toHaveBeenCalledWith('conn-1');
    expect(fetchConnectedApps).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
    expect(rows(page)).toHaveLength(1);
    expect(rows(page)[0]!.text()).toContain('ChatGPT');
  });

  it('says a failed disconnect in the dialog and keeps the app listed', async () => {
    disconnectApp.mockRejectedValue(refusal(500, {}));
    const page = await openFor();

    await press('disconnect-app-submit-button');

    expect(dialog()).not.toBeNull();
    expect(dialog()!.textContent).toContain(SERVER_FAULT_MESSAGE);
    expect(fetchConnectedApps).toHaveBeenCalledTimes(1);
    expect(rows(page)).toHaveLength(2);
  });

  it('reads the list again when the app was already gone', async () => {
    disconnectApp.mockRejectedValue(refusal(404, { error: 'That app is not connected.' }));
    const page = await openFor();
    fetchConnectedApps.mockResolvedValue([CHATGPT]);

    await press('disconnect-app-submit-button');

    expect(dialog()).toBeNull();
    expect(rows(page)).toHaveLength(1);
  });
});

describe('the Connected apps page, its address', () => {
  it('is /account/connected-apps, and signed out goes to sign in and comes back', () => {
    expect(router.resolve('/account/connected-apps').name).toBe('connected-apps');
    const guard = requireSignIn as (to: unknown, from: unknown) => unknown;
    expect(guard(router.resolve('/account/connected-apps'), router.resolve('/'))).toEqual(
      loginAddress('/account/connected-apps'),
    );
  });
});
