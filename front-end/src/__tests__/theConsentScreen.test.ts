// @vitest-environment happy-dom
/**
 * The consent screen (T847 ticket 03): an AI app asked to act as the signed-in organizer, and the
 * organizer says yes or no on `/connect/:requestId`. A refused request lands on
 * `/connect/refused` and says why.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { AxiosError } from 'axios';

const fetchConnectionRequest = vi.fn();
const allowConnection = vi.fn();
const denyConnection = vi.fn();
vi.mock('@/utils/connectedApps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/connectedApps')>()),
  fetchConnectionRequest: (id: string) => fetchConnectionRequest(id),
  allowConnection: (id: string, changes: boolean) => allowConnection(id, changes),
  denyConnection: (id: string) => denyConnection(id),
}));

const route = { params: { requestId: 'req-1' }, query: {} as Record<string, string> };
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => route,
}));

import router, { requireSignIn } from '@/router';
import { loginAddress } from '@/utils/signInNext';
import ConnectAppView from '@/views/ConnectAppView.vue';
import ConnectRefusedView from '@/views/ConnectRefusedView.vue';

const ENDED = 'This connection request has ended. Start again from the app.';
const CLIENT_REFUSED =
  "This app's details could not be read, so Conventioner cannot connect it. Try again from the app later.";
const REDIRECT_REFUSED =
  'This app asked to send you somewhere it did not register, so Conventioner stopped here.';

const ASKS_TO_CHANGE = {
  clientName: 'Claude',
  clientHost: 'claude.example',
  redirectHost: 'claude.example',
  asksToChange: true,
  organizations: ['Ember Makers', 'Riverside Collective'],
};
const READS_ONLY = { ...ASKS_TO_CHANGE, asksToChange: false, organizations: [] };

function refusal(status: number, data: unknown) {
  return Object.assign(new AxiosError('refused'), { response: { status, data } });
}

async function open(request: unknown = ASKS_TO_CHANGE) {
  fetchConnectionRequest.mockResolvedValue(request);
  const wrapper = mount(ConnectAppView, { global: { stubs: { RouterLink: RouterLinkStub } } });
  await flushPromises();
  return wrapper;
}

const text = (wrapper: ReturnType<typeof mount>, id: string) =>
  wrapper.get(`[data-testid="${id}"]`).text();

const assign = vi.fn();
const realLocation = window.location;

beforeEach(() => {
  route.params.requestId = 'req-1';
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, assign },
  });
});

afterEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

describe('the consent screen', () => {
  it('names the app, and the two hosts that tell a lookalike apart', async () => {
    const wrapper = await open({ ...ASKS_TO_CHANGE, redirectHost: 'localhost:8080' });

    expect(fetchConnectionRequest).toHaveBeenCalledWith('req-1');
    expect(text(wrapper, 'connect-heading')).toBe('Connect Claude to Conventioner');
    expect(text(wrapper, 'connect-comes-from')).toBe(
      'Claude comes from claude.example and will return you to localhost:8080.',
    );
    expect(text(wrapper, 'connect-client-host')).toBe('claude.example');
    expect(text(wrapper, 'connect-redirect-host')).toBe('localhost:8080');
  });

  it('always says it reads the organizer’s markets, with no control for it', async () => {
    const wrapper = await open(READS_ONLY);

    expect(text(wrapper, 'connect-read')).toBe(
      'Read your markets: their setup, application form and where each stands',
    );
    expect(wrapper.find('[data-testid="connect-read"] input').exists()).toBe(false);
  });

  it('shows the change tick, ticked, when the app asked to change', async () => {
    const wrapper = await open();

    const tick = wrapper.get<HTMLInputElement>('[data-testid="connect-changes"]');
    expect(tick.element.checked).toBe(true);
    expect(wrapper.text()).toContain(
      'Make changes to your markets: create a market, set it up, write its form and open applications',
    );
  });

  it('shows no change tick when the app asked only to read', async () => {
    const wrapper = await open(READS_ONLY);

    expect(wrapper.find('[data-testid="connect-changes"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Make changes to your markets');
  });

  it('names the organizations it acts in, and says it never reads applicants', async () => {
    const wrapper = await open();

    expect(text(wrapper, 'connect-acts-as-you')).toBe('It acts as you, wherever you have access:');
    expect(
      wrapper.findAll('[data-testid="connect-organizations"] li').map((li) => li.text()),
    ).toEqual(['Ember Makers', 'Riverside Collective']);
    expect(text(wrapper, 'connect-never-reads')).toBe(
      "It never reads applicants' names, addresses or answers.",
    );
  });

  it('says an organizer in no organization has none for it to reach, and still says the line', async () => {
    const wrapper = await open(READS_ONLY);

    expect(text(wrapper, 'connect-acts-as-you')).toBe(
      'It acts as you, and you are in no organization yet, so there is nothing for it to reach.',
    );
    expect(wrapper.find('[data-testid="connect-organizations"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="connect-never-reads"]').exists()).toBe(true);
  });

  it('Allow sends the tick as it stands and goes to the address answered', async () => {
    allowConnection.mockResolvedValue('https://claude.example/cb?code=abc&state=s');
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(allowConnection).toHaveBeenCalledWith('req-1', true);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('https://claude.example/cb?code=abc&state=s');
  });

  it('Allow sends changes false once the tick is taken off', async () => {
    allowConnection.mockResolvedValue('https://claude.example/cb?code=abc');
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-changes"]').setValue(false);
    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(allowConnection).toHaveBeenCalledWith('req-1', false);
  });

  it('Allow sends changes false when the app asked only to read', async () => {
    allowConnection.mockResolvedValue('https://claude.example/cb?code=abc');
    const wrapper = await open(READS_ONLY);

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(allowConnection).toHaveBeenCalledWith('req-1', false);
  });

  it('Cancel goes to the address the denial answered', async () => {
    denyConnection.mockResolvedValue('https://claude.example/cb?error=access_denied&state=s');
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-cancel"]').trigger('click');
    await flushPromises();

    expect(denyConnection).toHaveBeenCalledWith('req-1');
    expect(allowConnection).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('https://claude.example/cb?error=access_denied&state=s');
  });

  it('keeps both buttons disabled once it is leaving, so nothing is answered twice', async () => {
    allowConnection.mockResolvedValue('https://claude.example/cb?code=abc');
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(wrapper.get('[data-testid="connect-allow"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[data-testid="connect-cancel"]').attributes('disabled')).toBeDefined();
  });

  it('never navigates to an answer that is not a web address', async () => {
    allowConnection.mockResolvedValue('javascript:alert(1)');
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(text(wrapper, 'connect-refused')).toBe('Your answer was not sent.');
    expect(wrapper.get('[data-testid="connect-allow"]').attributes('disabled')).toBeUndefined();
  });

  it('says a refused answer and keeps the screen', async () => {
    allowConnection.mockRejectedValue(refusal(400, { error: 'Something broke.' }));
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(text(wrapper, 'connect-refused')).toBe('Something broke.');
    expect(wrapper.find('[data-testid="connect-heading"]').exists()).toBe(true);
  });

  it('says an ended request in the server’s sentence, with a way to Markets', async () => {
    fetchConnectionRequest.mockRejectedValue(refusal(404, { error: ENDED }));
    const wrapper = mount(ConnectAppView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();

    expect(text(wrapper, 'connect-ended')).toBe(ENDED);
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toBe('/markets');
    expect(wrapper.find('[data-testid="connect-allow"]').exists()).toBe(false);
  });

  it('says the ended sentence when the request ends under the organizer’s answer', async () => {
    allowConnection.mockRejectedValue(refusal(404, { error: ENDED }));
    const wrapper = await open();

    await wrapper.get('[data-testid="connect-allow"]').trigger('click');
    await flushPromises();

    expect(text(wrapper, 'connect-ended')).toBe(ENDED);
    expect(assign).not.toHaveBeenCalled();
  });

  it('offers to read again when the read failed for another reason', async () => {
    fetchConnectionRequest.mockRejectedValueOnce(refusal(500, { error: 'Not now.' }));
    const wrapper = mount(ConnectAppView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();

    expect(wrapper.find('[data-testid="connect-read-failed"]').exists()).toBe(true);

    fetchConnectionRequest.mockResolvedValue(ASKS_TO_CHANGE);
    await wrapper.get('[data-testid="connect-retry"]').trigger('click');
    await flushPromises();

    expect(text(wrapper, 'connect-heading')).toBe('Connect Claude to Conventioner');
  });
});

describe('the refused page', () => {
  const sentence = (reason?: string) => {
    route.query = reason === undefined ? {} : { reason };
    const wrapper = mount(ConnectRefusedView);
    return wrapper.get('[data-testid="connect-refused-reason"]').text();
  };

  it('says an app whose details could not be read', () => {
    expect(sentence('client')).toBe(CLIENT_REFUSED);
  });

  it('says an app that asked to go somewhere it did not register', () => {
    expect(sentence('redirect')).toBe(REDIRECT_REFUSED);
  });

  it.each([undefined, 'nonsense', 'constructor', '__proto__'])(
    'says a plain sentence for the reason %s',
    (reason) => {
      expect(sentence(reason)).toBe(
        'This connection could not be started. Try again from the app.',
      );
    },
  );
});

describe('the routes', () => {
  it('sends a signed-out organizer from a request to sign in, to return to it', () => {
    const to = router.resolve('/connect/req-1');
    expect(to.name).toBe('connect-app');
    expect(to.meta.public).toBeUndefined();

    const guard = requireSignIn as (to: unknown, from: unknown) => unknown;
    expect(guard(to, router.resolve('/'))).toEqual(loginAddress('/connect/req-1'));
  });

  it('keeps the refused page public and its own route, never a request’s id', () => {
    const to = router.resolve('/connect/refused?reason=client');
    expect(to.name).toBe('connect-refused');
    expect(to.meta.public).toBe(true);
  });

  it('is not taken by a market’s public address', () => {
    expect(router.resolve('/connect/req-1').name).not.toBe('market-page');
  });
});
