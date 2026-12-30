// @vitest-environment happy-dom
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { AxiosError } from 'axios';

const fetchInvitations = vi.fn();
const acceptInvitation = vi.fn();
const declineInvitation = vi.fn();
vi.mock('@/utils/invitations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/invitations')>()),
  fetchInvitations: () => fetchInvitations(),
  acceptInvitation: (id: string) => acceptInvitation(id),
  declineInvitation: (send: unknown) => declineInvitation(send),
}));

import router, { requireSignIn } from '@/router';
import { loginAddress } from '@/utils/signInNext';
import { api, SERVER_FAULT_MESSAGE } from '@/utils/api';
import InvitationsView from '@/views/InvitationsView.vue';
import type { Invitation } from '@/assets/types/datatypes';

const TO_A_MARKET: Invitation = {
  id: 'inv-1',
  kind: 'market',
  targetId: 'market-1',
  targetName: 'Riverside Spring Market',
  role: 'editor',
  invitedBy: 'dana@ember.test',
  sentAt: '2026-11-24T12:00:00+00:00',
  endsAt: '2026-12-08T12:00:00+00:00',
};
const TO_AN_ORGANIZATION: Invitation = {
  id: 'inv-2',
  kind: 'organization',
  targetId: 'org-1',
  targetName: 'Ember Makers',
  role: 'member',
  invitedBy: 'olive@ember.test',
  sentAt: '2026-11-23T12:00:00+00:00',
  endsAt: '2026-12-07T12:00:00+00:00',
};

const SENT_AGAIN =
  'That invitation was sent again meanwhile. Read the invitations again, and decline it if you ' +
  'still mean to.';
const SENT_AGAIN_BEFORE_ACCEPT =
  'That invitation was sent again meanwhile. Read the invitations again, and accept it if you ' +
  'still mean to.';
const ENDED =
  'This invitation has ended: it was withdrawn, it ran out, or whoever sent it can no longer ' +
  'give it. Ask them to invite you again.';

function refusal(status: number, data: unknown) {
  return Object.assign(new AxiosError('refused'), { response: { status, data } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function mountPage() {
  const wrapper = mount(InvitationsView, {
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

const rows = (wrapper: Page) => wrapper.findAll('[data-testid="invitation-row"]');
const row = (wrapper: Page, index = 0) => rows(wrapper)[index]!;
const press = async (wrapper: Page, which: 'accept' | 'decline', index = 0) => {
  await row(wrapper, index).get(`[data-testid="invitation-${which}"]`).trigger('click');
  await flushPromises();
};

afterEach(() => {
  vi.unstubAllEnvs();
  fetchInvitations.mockReset();
  acceptInvitation.mockReset();
  declineInvitation.mockReset();
  document.body.innerHTML = '';
});

describe('the Invitations page’s address', () => {
  it('is a page of its own, never read as a market’s slug', () => {
    expect(router.resolve('/invitations').name).toBe('invitations');
  });

  it('is signed in: a signed-out person goes to sign in, and comes back to it', () => {
    const to = router.resolve('/invitations');
    expect(to.matched.some((record) => record.meta.public === true)).toBe(false);
    const guard = requireSignIn as (to: unknown, from: unknown) => unknown;
    expect(guard(to, router.resolve('/'))).toEqual(loginAddress('/invitations'));
  });
});

describe('the Invitations page, as it reads', () => {
  it('says it is loading while it first reads', async () => {
    fetchInvitations.mockReturnValue(new Promise(() => {}));
    const wrapper = mount(InvitationsView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe('Invitations');
    expect(wrapper.get('[data-testid="invitations-loading"]').text()).toBe('Loading invitations…');
  });

  it('says so when none wait', async () => {
    fetchInvitations.mockResolvedValue([]);
    const wrapper = await mountPage();
    expect(wrapper.get('[data-testid="invitations-none"]').text()).toBe(
      'No invitations are waiting for you.',
    );
    expect(rows(wrapper)).toHaveLength(0);
  });

  it('says a failed read, and reads again on Try again', async () => {
    fetchInvitations.mockRejectedValueOnce(refusal(403, {}));
    fetchInvitations.mockResolvedValueOnce([TO_A_MARKET]);
    const wrapper = await mountPage();
    expect(wrapper.get('[data-testid="invitations-read-failed"]').text()).toContain(
      'Could not read your invitations.',
    );
    await wrapper.get('[data-testid="invitations-retry"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="invitations-read-failed"]').exists()).toBe(false);
    expect(rows(wrapper)).toHaveLength(1);
  });

  it('words each invitation: who, to what, as what, and until when', async () => {
    vi.stubEnv('TZ', 'UTC');
    fetchInvitations.mockResolvedValue([TO_A_MARKET, TO_AN_ORGANIZATION]);
    const wrapper = await mountPage();
    expect(row(wrapper, 0).get('[data-testid="invitation-sentence"]').text()).toBe(
      'dana@ember.test invited you to Riverside Spring Market as an Editor.',
    );
    expect(row(wrapper, 0).get('[data-testid="invitation-until"]').text()).toBe(
      'Until 8 December, 12:00.',
    );
    expect(row(wrapper, 1).get('[data-testid="invitation-sentence"]').text()).toBe(
      'olive@ember.test invited you to the organization Ember Makers as a member.',
    );
    expect(row(wrapper, 1).get('[data-testid="invitation-until"]').text()).toBe(
      'Until 7 December, 12:00.',
    );
    for (const role of ['admin', 'viewer'] as const) {
      fetchInvitations.mockResolvedValue([{ ...TO_A_MARKET, role }]);
      const again = await mountPage();
      expect(row(again).get('[data-testid="invitation-sentence"]').text()).toBe(
        `dana@ember.test invited you to Riverside Spring Market as ${
          role === 'admin' ? 'an Admin' : 'a Viewer'
        }.`,
      );
      again.unmount();
    }
    expect(row(wrapper, 0).get('[data-testid="invitation-accept"]').classes()).toContain(
      'btn--primary',
    );
    expect(row(wrapper, 0).get('[data-testid="invitation-decline"]').classes()).toContain(
      'btn--secondary',
    );
  });
});

describe('answering an invitation', () => {
  it('says what accepting a market invitation made them, links the market, and takes the focus there', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET, TO_AN_ORGANIZATION]);
    acceptInvitation.mockResolvedValue({
      kind: 'market',
      targetId: 'market-1',
      targetName: 'Riverside Spring Market',
      role: 'editor',
    });
    const wrapper = await mountPage();
    await press(wrapper, 'accept');
    expect(acceptInvitation).toHaveBeenCalledWith('inv-1');
    const outcome = row(wrapper).get('[data-testid="invitation-outcome"]');
    expect(outcome.text()).toBe('You are now an Editor on Riverside Spring Market.');
    expect(document.activeElement).toBe(outcome.element);
    const link = row(wrapper).getComponent(RouterLinkStub);
    expect(link.props('to')).toBe('/markets/market-1');
    expect(link.text()).toBe('Open Riverside Spring Market');
    expect(row(wrapper).find('[data-testid="invitation-accept"]').exists()).toBe(false);
    expect(rows(wrapper)).toHaveLength(2);
    expect(row(wrapper, 1).find('[data-testid="invitation-accept"]').exists()).toBe(true);
  });

  it('says what accepting an organization invitation made them, and links Organizations', async () => {
    fetchInvitations.mockResolvedValue([TO_AN_ORGANIZATION]);
    acceptInvitation.mockResolvedValue({
      kind: 'organization',
      targetId: 'org-1',
      targetName: 'Ember Makers',
      role: 'member',
    });
    const wrapper = await mountPage();
    await press(wrapper, 'accept');
    expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You are now a member of Ember Makers.',
    );
    const link = row(wrapper).getComponent(RouterLinkStub);
    expect(link.props('to')).toBe('/organizations');
    expect(link.text()).toBe('Open Organizations');
  });

  it('says a decline, and takes the focus there', async () => {
    fetchInvitations.mockResolvedValue([TO_AN_ORGANIZATION]);
    declineInvitation.mockResolvedValue(undefined);
    const wrapper = await mountPage();
    await press(wrapper, 'decline');
    expect(declineInvitation).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inv-2', sentAt: TO_AN_ORGANIZATION.sentAt }),
    );
    const outcome = row(wrapper).get('[data-testid="invitation-outcome"]');
    expect(outcome.text()).toBe('You declined the invitation to Ember Makers.');
    expect(document.activeElement).toBe(outcome.element);
    expect(row(wrapper).find('[data-testid="invitation-decline"]').exists()).toBe(false);
  });

  it('holds both buttons while an answer is out, and a second press sends nothing', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET]);
    const answer = deferred<unknown>();
    acceptInvitation.mockReturnValue(answer.promise);
    const wrapper = await mountPage();
    await press(wrapper, 'accept');
    expect(row(wrapper).get('[data-testid="invitation-accept"]').attributes('disabled')).toBe('');
    expect(row(wrapper).get('[data-testid="invitation-decline"]').attributes('disabled')).toBe('');
    await press(wrapper, 'accept');
    await press(wrapper, 'decline');
    expect(acceptInvitation).toHaveBeenCalledTimes(1);
    expect(declineInvitation).not.toHaveBeenCalled();
    answer.resolve({ kind: 'market', targetId: 'market-1', targetName: 'R', role: 'editor' });
    await flushPromises();
    expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You are now an Editor on R.',
    );
  });

  it('says an ended invitation in the server’s words, and takes its buttons away', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET]);
    acceptInvitation.mockRejectedValue(refusal(404, { error: ENDED, code: 'invitation_ended' }));
    const wrapper = await mountPage();
    await press(wrapper, 'accept');
    const outcome = row(wrapper).get('[data-testid="invitation-outcome"]');
    expect(outcome.text()).toBe(ENDED);
    expect(document.activeElement).toBe(outcome.element);
    expect(row(wrapper).find('[data-testid="invitation-accept"]').exists()).toBe(false);
    expect(row(wrapper).find('[data-testid="invitation-decline"]').exists()).toBe(false);
  });

  it.each([
    [
      'a market',
      'You already have a role on this market, so this invitation has ended. Ask its owner or an Admin to change your role.',
    ],
    ['an organization', 'You are already in this organization, so this invitation has ended.'],
  ])(
    'says the invitation to %s they are already in has ended, its buttons gone',
    async (_, words) => {
      fetchInvitations.mockResolvedValue([TO_A_MARKET]);
      acceptInvitation.mockRejectedValue(refusal(400, { error: words }));
      const wrapper = await mountPage();
      await press(wrapper, 'accept');
      expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(words);
      expect(row(wrapper).find('[data-testid="invitation-accept"]').exists()).toBe(false);
    },
  );

  it('says a server fault in its row, and keeps the buttons to answer again', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET]);
    acceptInvitation
      .mockRejectedValueOnce(refusal(500, { error: 'Internal server error' }))
      .mockResolvedValueOnce({
        kind: 'market',
        targetId: 'market-1',
        targetName: 'Riverside Spring Market',
        role: 'editor',
      });
    const wrapper = await mountPage();
    await press(wrapper, 'accept');
    expect(row(wrapper).get('[data-testid="invitation-refused"]').text()).toBe(
      SERVER_FAULT_MESSAGE,
    );
    expect(row(wrapper).get('[data-testid="invitation-accept"]').attributes('disabled')).toBe(
      undefined,
    );
    await press(wrapper, 'accept');
    expect(acceptInvitation).toHaveBeenCalledTimes(2);
    expect(row(wrapper).find('[data-testid="invitation-refused"]').exists()).toBe(false);
    expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You are now an Editor on Riverside Spring Market.',
    );
  });

  it.each([
    ['accept', acceptInvitation, 500],
    ['decline', declineInvitation, 500],
    ['accept', acceptInvitation, 409],
    ['decline', declineInvitation, 409],
  ] as const)(
    'gives the focus back to %s once it is refused and the browser dropped it',
    async (which, send, status) => {
      fetchInvitations.mockResolvedValue([TO_A_MARKET]);
      send.mockImplementation(() => {
        (document.activeElement as HTMLElement).blur();
        return Promise.reject(refusal(status, { error: SENT_AGAIN }));
      });
      const wrapper = await mountPage();
      const button = row(wrapper).get<HTMLButtonElement>(`[data-testid="invitation-${which}"]`);
      button.element.focus();
      await press(wrapper, which);
      expect(document.activeElement).toBe(button.element);
    },
  );

  it('leaves the focus where the person moved it while the answer was out', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET, TO_AN_ORGANIZATION]);
    const answer = deferred<unknown>();
    declineInvitation.mockReturnValue(answer.promise);
    const wrapper = await mountPage();
    await press(wrapper, 'decline');
    const elsewhere = row(wrapper, 1).get<HTMLButtonElement>('[data-testid="invitation-accept"]');
    elsewhere.element.focus();
    answer.reject(refusal(500, {}));
    await flushPromises();
    expect(document.activeElement).toBe(elsewhere.element);
  });

  it('says a failed connection in its row, the buttons kept', async () => {
    fetchInvitations.mockResolvedValue([TO_A_MARKET]);
    declineInvitation.mockRejectedValue(Object.assign(new AxiosError('Network Error'), {}));
    const wrapper = await mountPage();
    await press(wrapper, 'decline');
    expect(row(wrapper).get('[data-testid="invitation-refused"]').text()).toBe(
      'You seem to be offline. Check the connection and try again.',
    );
    expect(row(wrapper).find('[data-testid="invitation-decline"]').exists()).toBe(true);
  });
});

describe('answering a page read before the invitation was sent again', () => {
  const NEWER = { ...TO_A_MARKET, role: 'admin' as const, sentAt: '2026-11-25T12:00:00+00:00' };

  it('names the send in the request', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    onTestFinished(() => post.mockRestore());
    const actual =
      await vi.importActual<typeof import('@/utils/invitations')>('@/utils/invitations');
    await actual.declineInvitation({ id: 'inv-1', sentAt: TO_A_MARKET.sentAt });
    expect(post).toHaveBeenCalledWith('/invitations/inv-1/decline', undefined, {
      params: { sentAt: TO_A_MARKET.sentAt },
    });
  });

  it('says so, reads the list again in place, and declines the newer send', async () => {
    fetchInvitations.mockResolvedValueOnce([TO_A_MARKET, TO_AN_ORGANIZATION]);
    declineInvitation.mockResolvedValueOnce(undefined);
    const wrapper = await mountPage();
    await press(wrapper, 'decline', 1);

    const readAgain = deferred<Invitation[]>();
    fetchInvitations.mockReturnValueOnce(readAgain.promise);
    declineInvitation.mockRejectedValueOnce(refusal(409, { error: SENT_AGAIN }));
    await press(wrapper, 'decline');
    expect(wrapper.find('[data-testid="invitations-loading"]').exists()).toBe(false);
    expect(fetchInvitations).toHaveBeenCalledTimes(2);
    readAgain.resolve([NEWER]);
    await flushPromises();

    expect(rows(wrapper)).toHaveLength(2);
    expect(row(wrapper).get('[data-testid="invitation-sentence"]').text()).toBe(
      'dana@ember.test invited you to Riverside Spring Market as an Admin.',
    );
    expect(row(wrapper).get('[data-testid="invitation-refused"]').text()).toBe(SENT_AGAIN);
    expect(row(wrapper, 1).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You declined the invitation to Ember Makers.',
    );

    declineInvitation.mockResolvedValueOnce(undefined);
    await press(wrapper, 'decline');
    expect(declineInvitation).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'inv-1', sentAt: NEWER.sentAt }),
    );
    expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You declined the invitation to Riverside Spring Market.',
    );
  });

  it('says an accept changed, reads the newer send in place, and accepts that one', async () => {
    fetchInvitations.mockResolvedValueOnce([TO_A_MARKET]);
    fetchInvitations.mockResolvedValueOnce([NEWER]);
    acceptInvitation.mockRejectedValueOnce(refusal(409, { error: SENT_AGAIN_BEFORE_ACCEPT }));
    acceptInvitation.mockResolvedValueOnce({
      kind: 'market',
      targetId: 'market-1',
      targetName: 'Riverside Spring Market',
      role: 'admin',
    });
    const wrapper = await mountPage();
    await press(wrapper, 'accept');

    expect(fetchInvitations).toHaveBeenCalledTimes(2);
    expect(row(wrapper).get('[data-testid="invitation-sentence"]').text()).toBe(
      'dana@ember.test invited you to Riverside Spring Market as an Admin.',
    );
    expect(row(wrapper).get('[data-testid="invitation-refused"]').text()).toBe(
      SENT_AGAIN_BEFORE_ACCEPT,
    );
    expect(row(wrapper).find('[data-testid="invitation-outcome"]').exists()).toBe(false);

    await press(wrapper, 'accept');
    expect(row(wrapper).get('[data-testid="invitation-outcome"]').text()).toBe(
      'You are now an Admin on Riverside Spring Market.',
    );
  });

  it('lists an invitation that came meanwhile, after those shown', async () => {
    fetchInvitations.mockResolvedValueOnce([TO_A_MARKET]);
    fetchInvitations.mockResolvedValueOnce([TO_AN_ORGANIZATION, NEWER]);
    declineInvitation.mockRejectedValueOnce(refusal(409, { error: SENT_AGAIN }));
    const wrapper = await mountPage();
    await press(wrapper, 'decline');
    expect(rows(wrapper).map((r) => r.get('[data-testid="invitation-sentence"]').text())).toEqual([
      'dana@ember.test invited you to Riverside Spring Market as an Admin.',
      'olive@ember.test invited you to the organization Ember Makers as a member.',
    ]);
  });

  it('keeps the list and its words when the read after it fails', async () => {
    fetchInvitations.mockResolvedValueOnce([TO_A_MARKET]);
    fetchInvitations.mockRejectedValueOnce(refusal(500, {}));
    declineInvitation.mockRejectedValueOnce(refusal(409, { error: SENT_AGAIN }));
    const wrapper = await mountPage();
    await press(wrapper, 'decline');
    expect(wrapper.find('[data-testid="invitations-read-failed"]').exists()).toBe(false);
    expect(rows(wrapper)).toHaveLength(1);
    expect(row(wrapper).get('[data-testid="invitation-refused"]').text()).toBe(SENT_AGAIN);
  });
});

describe('the moment an invitation is said to wait until', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    ['UTC', '2026-12-08T16:44:00Z', '8 December, 16:44'],
    ['Asia/Singapore', '2026-12-08T16:44:00Z', '9 December, 00:44'],
    ['America/Los_Angeles', '2026-12-08T16:44:00Z', '8 December, 08:44'],
    ['Asia/Singapore', '2026-12-08T16:00:00Z', '9 December, 00:00'],
    ['UTC', '2027-01-01T05:07:00Z', '1 January, 05:07'],
  ])('in %s, one ending at %s waits until %s', async (tz, endsAt, until) => {
    vi.stubEnv('TZ', tz);
    const { endsOn } =
      await vi.importActual<typeof import('@/utils/invitations')>('@/utils/invitations');
    expect(endsOn({ endsAt })).toBe(until);
  });

  it('names the day it ends on that day itself, never one gone by', async () => {
    vi.stubEnv('TZ', 'UTC');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
    const { endsOn } =
      await vi.importActual<typeof import('@/utils/invitations')>('@/utils/invitations');
    expect(endsOn({ endsAt: '2026-12-08T16:44:00Z' })).toBe('8 December, 16:44');
  });

  it('leaves the zone as it found it', () => {
    const zone = process.env.TZ;
    vi.stubEnv('TZ', 'Asia/Singapore');
    vi.unstubAllEnvs();
    expect(process.env.TZ).toBe(zone);
  });
});
