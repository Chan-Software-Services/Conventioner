// @vitest-environment happy-dom
import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const fetchOrganizations = vi.fn();
vi.mock('@/utils/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/organizations')>()),
  fetchOrganizations: () => fetchOrganizations(),
}));
const post = vi.fn();
const get = vi.fn();
vi.mock('@/utils/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/api')>()),
  api: {
    post: (...args: unknown[]) => post(...args),
    get: (...args: unknown[]) => get(...args),
  },
}));

import { createMemoryHistory, createRouter } from 'vue-router';
import OrganizationsView from '@/views/OrganizationsView.vue';
import AppDialog from '@/components/AppDialog.vue';
import ManageOrgOverlay from '@/views/ManageOrgOverlay.vue';

async function at(address: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/organizations', name: 'organizations', component: OrganizationsView }],
  });
  await router.push(address);
  await router.isReady();
  return router;
}

async function mountAt(address = '/organizations') {
  const router = await at(address);
  const wrapper = mount(OrganizationsView, {
    global: { plugins: [router], stubs: { ManageOrgOverlay: true } },
  });
  return { router, wrapper };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const OLD = { id: 'org-1', name: 'Riverside Makers', userRole: 'owner', marketCount: 0 };
const NEW = { id: 'org-2', name: 'Harbour Collective', userRole: 'owner', marketCount: 0 };

const managed = (org: typeof OLD) => ({
  ...org,
  ownerEmail: 'owner@example.com',
  adminPeople: [],
  memberPeople: [],
  marketsWithOwnRole: {},
});

async function create(wrapper: ReturnType<typeof mount>, name: string) {
  await wrapper.get('[data-testid="organizations-create-button"]').trigger('click');
  await flushPromises();
  await wrapper.get('[data-testid="organizations-create-name-input"]').setValue(name);
  wrapper
    .findAllComponents(AppDialog)
    .find((dialog) => dialog.props('testid') === 'organizations-create')!
    .vm.$emit('submit');
  await flushPromises();
}

describe('the organizations list', () => {
  it('keeps the newest read when an older one answers after it', async () => {
    const opening = deferred<unknown[]>();
    const afterCreate = deferred<unknown[]>();
    fetchOrganizations
      .mockReturnValueOnce(opening.promise)
      .mockReturnValueOnce(afterCreate.promise);
    post.mockResolvedValue({ data: {} });

    const { wrapper } = await mountAt();
    await create(wrapper, 'Harbour Collective');
    afterCreate.resolve([OLD, NEW]);
    await flushPromises();
    opening.resolve([OLD]);
    await flushPromises();

    expect(wrapper.text()).toContain('Harbour Collective');
  });

  it('keeps the cards on screen while it reads the list again', async () => {
    fetchOrganizations.mockResolvedValueOnce([OLD]);
    post.mockResolvedValue({ data: {} });
    const { wrapper } = await mountAt();
    await flushPromises();
    expect(wrapper.text()).toContain('Riverside Makers');

    const again = deferred<unknown[]>();
    fetchOrganizations.mockReturnValueOnce(again.promise);
    await create(wrapper, 'Harbour Collective');
    expect(wrapper.text()).toContain('Riverside Makers');
    expect(wrapper.text()).not.toContain('Loading organizations');
    again.resolve([OLD, NEW]);
  });
});

describe("an organization's card", () => {
  it('counts the markets the read counted, as the Remove confirmation over it does', async () => {
    fetchOrganizations.mockResolvedValueOnce([{ ...OLD, marketCount: 11 }]);
    const { wrapper } = await mountAt();
    await flushPromises();

    const facts = wrapper.get('[data-testid="organization-card"] .summary-card-facts');
    expect(facts.text()).toContain('Markets');
    expect(facts.get('dd').text()).toBe('11');
  });
});

describe('an organization’s card, by whether it is approved (T832)', () => {
  const NOT_APPROVED = '[data-testid="organization-not-approved"]';

  it('says "Not approved to create markets" on an unapproved organization, to all its people', async () => {
    fetchOrganizations.mockResolvedValueOnce([
      { ...OLD, approved: false },
      { ...NEW, approved: false, userRole: 'member' },
    ]);
    const { wrapper } = await mountAt();
    await flushPromises();

    const cards = wrapper.findAll('[data-testid="organization-card"]');
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.get(NOT_APPROVED).text()).toBe('Not approved to create markets');
    }
  });

  it('says nothing more on an approved one', async () => {
    fetchOrganizations.mockResolvedValueOnce([{ ...OLD, approved: true }]);
    const { wrapper } = await mountAt();
    await flushPromises();

    const card = wrapper.get('[data-testid="organization-card"]');
    expect(card.find(NOT_APPROVED).exists()).toBe(false);
    expect(card.text()).not.toContain('approved');
  });
});

describe('the organizations list, when its read fails', () => {
  it('says the organizer seems offline, and Try again reads the list again', async () => {
    fetchOrganizations.mockRejectedValueOnce({ isAxiosError: true, request: {} });
    const { wrapper } = await mountAt();
    await flushPromises();

    expect(wrapper.get('[data-testid="organizations-read-failed"]').text()).toContain(
      'You seem to be offline. Check the connection and try again.',
    );

    fetchOrganizations.mockResolvedValueOnce([OLD]);
    await wrapper.get('[data-testid="organizations-retry"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="organizations-read-failed"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Riverside Makers');
  });
});

describe('Manage organization from its address', () => {
  const manage = (wrapper: ReturnType<typeof mount>) => wrapper.getComponent(ManageOrgOverlay);

  it('opens for the organization `?manage=` names once the list has loaded', async () => {
    fetchOrganizations.mockResolvedValueOnce([OLD, NEW]);
    const { wrapper } = await mountAt('/organizations?manage=org-2');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(true);
    expect(manage(wrapper).props('org')).toMatchObject({ id: 'org-2' });
  });

  it('drops the key when it closes, so a refresh or Back does not open it again', async () => {
    fetchOrganizations.mockResolvedValue([OLD, NEW]);
    const { router, wrapper } = await mountAt('/organizations?manage=org-2');
    await flushPromises();

    manage(wrapper).vm.$emit('manageClose');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(false);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("drops a key that names none of the reader's organizations, and opens nothing", async () => {
    fetchOrganizations.mockResolvedValueOnce([OLD]);
    const { router, wrapper } = await mountAt('/organizations?manage=org-9');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(false);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it('keeps the key through a failed read, and opens it once Try again reads the list', async () => {
    fetchOrganizations.mockRejectedValueOnce({ isAxiosError: true, request: {} });
    const { router, wrapper } = await mountAt('/organizations?manage=org-1');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(false);
    expect(router.currentRoute.value.query).toEqual({ manage: 'org-1' });

    fetchOrganizations.mockResolvedValueOnce([OLD]);
    await wrapper.get('[data-testid="organizations-retry"]').trigger('click');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(true);
    expect(manage(wrapper).props('org')).toMatchObject({ id: 'org-1' });
  });

  it('drops the key once a read after a failed one names none of the reader’s', async () => {
    fetchOrganizations.mockRejectedValueOnce({ isAxiosError: true, request: {} });
    const { router, wrapper } = await mountAt('/organizations?manage=org-9');
    await flushPromises();

    fetchOrganizations.mockResolvedValueOnce([OLD]);
    await wrapper.get('[data-testid="organizations-retry"]').trigger('click');
    await flushPromises();

    expect(manage(wrapper).props('manageOpen')).toBe(false);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it('waits for the read a create sends after a failed one before it judges the key', async () => {
    fetchOrganizations.mockRejectedValueOnce({ isAxiosError: true, request: {} });
    post.mockReset().mockResolvedValue({ data: {} });
    const { router, wrapper } = await mountAt('/organizations?manage=org-1');
    await flushPromises();

    const again = deferred<unknown[]>();
    fetchOrganizations.mockReturnValueOnce(again.promise);
    await create(wrapper, 'Harbour Collective');

    expect(router.currentRoute.value.query).toEqual({ manage: 'org-1' });
    expect(wrapper.text()).not.toContain('No organizations found');
    expect(wrapper.find('[data-testid="organizations-read-failed"]').exists()).toBe(true);

    again.resolve([OLD, NEW]);
    await flushPromises();

    expect(wrapper.find('[data-testid="organizations-read-failed"]').exists()).toBe(false);
    expect(manage(wrapper).props('manageOpen')).toBe(true);
    expect(manage(wrapper).props('org')).toMatchObject({ id: 'org-1' });
  });
});

describe('Manage organization, opened again from the list', () => {
  it('starts with both invite rows empty after Escape or the close button', async () => {
    fetchOrganizations.mockReset().mockResolvedValue([managed(OLD), managed(NEW)]);
    get.mockResolvedValue({ data: { invitations: [] } });
    const router = await at('/organizations');
    const wrapper = mount(OrganizationsView, {
      attachTo: document.body,
      global: { plugins: [router] },
    });
    await flushPromises();

    const find = (testid: string) => wrapper.find(`[data-testid="${testid}"]`);
    const press = async (testid: string) => {
      await find(testid).trigger('click');
      await flushPromises();
    };
    const manage = async ({ name }: typeof OLD) => {
      const card = wrapper
        .findAll('[data-testid="organization-card"]')
        .find((each) => each.text().includes(name))!;
      await card.get('[data-testid="organizations-manage-button"]').trigger('click');
      await flushPromises();
      expect(find('manage-org-window').text()).toContain(name);
    };
    const field = (row: string) =>
      wrapper.get<HTMLInputElement>(`[data-testid="manage-org-add-${row}-input"]`);
    const openBothAndType = async () => {
      const cameUpWith: string[] = [];
      for (const row of ['admin', 'member']) {
        await press(`manage-org-add-${row}-button`);
        cameUpWith.push(field(row).element.value);
        await field(row).setValue(`new.${row}@example.com`);
      }
      return cameUpWith;
    };

    await manage(OLD);
    expect(await openBothAndType()).toEqual(['', '']);
    await field('member').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(find('manage-org-window').exists()).toBe(false);

    await manage(NEW);
    expect(await openBothAndType()).toEqual(['', '']);
    await press('manage-org-close-button');
    expect(find('manage-org-window').exists()).toBe(false);

    await manage(NEW);
    expect(await openBothAndType()).toEqual(['', '']);
    wrapper.unmount();
  });
});

describe('where the keyboard goes when Manage organization closes', () => {
  type Listed = ReturnType<typeof managed>;

  async function openedOn(address: string) {
    fetchOrganizations.mockReset().mockResolvedValue([managed(OLD), managed(NEW)]);
    get.mockResolvedValue({ data: { invitations: [] } });
    const router = await at(address);
    const wrapper = mount(OrganizationsView, {
      attachTo: document.body,
      global: { plugins: [router] },
    });
    onTestFinished(() => wrapper.unmount());
    await flushPromises();
    return wrapper;
  }

  const manageButtonOf = (wrapper: ReturnType<typeof mount>, { name }: typeof OLD) =>
    wrapper
      .findAll('[data-testid="organization-card"]')
      .find((each) => each.text().includes(name))!
      .get<HTMLButtonElement>('[data-testid="organizations-manage-button"]');

  async function closeAndReadAgain(wrapper: ReturnType<typeof mount>, listed: Listed[]) {
    const again = deferred<Listed[]>();
    fetchOrganizations.mockReturnValueOnce(again.promise);
    await wrapper.get('[data-testid="manage-org-close-button"]').trigger('click');
    await flushPromises();
    again.resolve(listed);
    await flushPromises();
    expect(wrapper.find('[data-testid="manage-org-window"]').exists()).toBe(false);
  }

  const openings = [
    ['its address', async () => openedOn('/organizations?manage=org-2')],
    [
      'a button the click did not focus',
      async () => {
        const wrapper = await openedOn('/organizations');
        await manageButtonOf(wrapper, NEW).trigger('click');
        await flushPromises();
        return wrapper;
      },
    ],
    [
      'a focused button',
      async () => {
        const wrapper = await openedOn('/organizations');
        manageButtonOf(wrapper, NEW).element.focus();
        await manageButtonOf(wrapper, NEW).trigger('click');
        await flushPromises();
        return wrapper;
      },
    ],
  ] as const;

  it.each(openings)('is that organization’s Manage button, opened by %s', async (_, open) => {
    const wrapper = await open();

    await closeAndReadAgain(wrapper, [managed(OLD), managed(NEW)]);

    expect(document.activeElement).toBe(manageButtonOf(wrapper, NEW).element);
  });

  it.each(openings)(
    'is the list, once the organization has left it, opened by %s',
    async (_, open) => {
      const wrapper = await open();

      await closeAndReadAgain(wrapper, [managed(OLD)]);

      expect(document.activeElement).not.toBe(document.body);
      const list = wrapper.get('[role="group"]');
      expect(document.activeElement).toBe(list.element);
      const heading = document.getElementById(list.attributes('aria-labelledby')!);
      expect(heading?.textContent).toBe('Organizations');
    },
  );

  it('is the list, opened by its address while a search hides that organization', async () => {
    const wrapper = await openedOn('/organizations?search=Riverside&manage=org-2');
    expect(wrapper.findAll('[data-testid="organization-card"]')).toHaveLength(1);

    await closeAndReadAgain(wrapper, [managed(OLD), managed(NEW)]);

    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(wrapper.get('[role="group"]').element);
  });
});

describe('New organization', () => {
  const refused = (sentence: string) =>
    Object.assign(new Error('refused'), {
      isAxiosError: true,
      response: { status: 400, data: { error: sentence } },
    });

  async function openNew(wrapper: ReturnType<typeof mount>, name: string) {
    await wrapper.get('[data-testid="organizations-create-button"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="organizations-create-name-input"]').setValue(name);
  }

  const pressCreate = (wrapper: ReturnType<typeof mount>) =>
    (
      wrapper.get('[data-testid="organizations-create-window"] form').element as HTMLFormElement
    ).requestSubmit();
  const dialog = (wrapper: ReturnType<typeof mount>) =>
    wrapper.find('[data-testid="organizations-create-window"]');

  async function tryEveryClose(wrapper: ReturnType<typeof mount>) {
    for (const part of ['close-button', 'cancel-button', 'background']) {
      await wrapper.get(`[data-testid="organizations-create-${part}"]`).trigger('click');
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
  }

  it('makes one organization for two presses, and nothing closes it until it lands', async () => {
    fetchOrganizations.mockResolvedValue([OLD]);
    const answer = deferred<unknown>();
    post.mockReset().mockReturnValue(answer.promise);
    const { wrapper } = await mountAt();
    await flushPromises();
    await openNew(wrapper, 'Harbour Collective');

    pressCreate(wrapper);
    pressCreate(wrapper);
    await flushPromises();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/organizations', { name: 'Harbour Collective' });
    expect(
      wrapper.get('[data-testid="organizations-create-submit-button"]').attributes('disabled'),
    ).toBeDefined();
    await tryEveryClose(wrapper);
    expect(dialog(wrapper).exists()).toBe(true);

    fetchOrganizations.mockResolvedValue([OLD, NEW]);
    answer.resolve({ data: {} });
    await flushPromises();
    expect(dialog(wrapper).exists()).toBe(false);
    expect(wrapper.text()).toContain('Harbour Collective');
    wrapper.unmount();
  });

  it('says a refusal until the name changes, and not in its next opening', async () => {
    fetchOrganizations.mockResolvedValue([OLD]);
    post.mockReset().mockRejectedValue(refused('That name is taken.'));
    const { wrapper } = await mountAt();
    await flushPromises();
    await openNew(wrapper, 'Riverside Makers');

    pressCreate(wrapper);
    await flushPromises();
    const error = () => wrapper.find('[data-testid="organizations-create-error"]');
    expect(error().text()).toBe('That name is taken.');

    await wrapper.get('[data-testid="organizations-create-name-input"]').setValue('Riverside Two');
    expect(error().exists()).toBe(false);

    pressCreate(wrapper);
    await flushPromises();
    expect(error().text()).toBe('That name is taken.');
    await wrapper.get('[data-testid="organizations-create-cancel-button"]').trigger('click');
    await flushPromises();
    await openNew(wrapper, 'Harbour Collective');

    expect(error().exists()).toBe(false);
    wrapper.unmount();
  });
});
