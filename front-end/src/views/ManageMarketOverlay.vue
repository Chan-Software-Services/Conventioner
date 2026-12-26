<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import {
  type Market,
  MarketPhase,
  MarketRole,
  type PermissionTableRow,
  type MarketInvitationRole,
  type PersonWithAccess,
  type SentInvitation,
} from '@/assets/types/datatypes';
import { api, getApiErrorMessage, getApiErrorStatus, isMarketChanged } from '@/utils/api';
import { parseMarketFromApi } from '@/utils/market';
import { useMarketStore } from '@/stores/market';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { useServerRead } from '@/utils/useServerRead';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import HandOnMarketDialog from '@/components/HandOnMarketDialog.vue';
import MarketPermissions from '@/components/MarketPermissions.vue';
import HistorySection from '@/components/HistorySection.vue';
import InvitationSent from '@/components/InvitationSent.vue';
import InvitationsWaiting from '@/components/InvitationsWaiting.vue';
import ListFrame, { LIST_FIND_FROM } from '@/components/ListFrame.vue';
import MarketHistory from '@/components/MarketHistory.vue';
import {
  getRoleDisplayName,
  canManageRoles,
  getRolesForChange,
  GIVEN_ROLES,
} from '@/utils/permissions';
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { intakeModeOf } from '@/utils/marketGuide';
import { hasVendorPage } from '@/utils/vendorPage';
import { openInsteadOfStepping } from '@/utils/openInsteadOfStepping';
import { isTheReader } from '@/utils/personChoice';
import {
  alsoWords,
  marketRemoval,
  marketRoleChange,
  roleAddingNothing,
  roleWords,
} from '@/utils/peopleWithAccess';
import {
  fetchMarketInvitations,
  inviteToMarket,
  saidOf,
  withdrawMarketInvitation,
  type InviteSaid,
} from '@/utils/invitations';
import { useInvitationsWaiting } from '@/utils/useInvitationsWaiting';

const props = defineProps<{
  manageOpen: boolean;
  market: Market | null;
}>();

const emit = defineEmits<{
  manageClose: [];
}>();

const renameValue = ref('');
const showAddUserForm = ref(false);
const newUserEmail = ref('');
const newUserRole = ref<MarketRole>(MarketRole.Editor);
const addUserErrorLine = ref<HTMLElement | null>(null);
const inviteSent = ref<InviteSaid | null>(null);
const deleteConfirming = ref(false);
const changesMade = ref(0);
const userError = ref<{ userId: string; email: string; message: string } | null>(null);
const removing = ref<{
  userId: string;
  title: string;
  loses: string;
  keeps: string;
} | null>(null);
const peopleList = ref<HTMLElement | null>(null);
const peopleWords = ref('');
const roleChange = ref<
  | ({
      userId: string;
      email: string;
      held: MarketRole;
      role: MarketRole;
      select: HTMLSelectElement;
    } & ReturnType<typeof marketRoleChange>)
  | null
>(null);
const handingOn = ref(false);

const openOn = () => (props.manageOpen ? (props.market?.id ?? null) : null);

const read = useServerRead<string, Market>(
  openOn,
  (id) =>
    api
      .get(`/markets/${encodeURIComponent(id)}`)
      .then((response) => parseMarketFromApi(response.data.market)),
  { failure: 'The market could not be loaded.' },
);
watch(
  () => read.data.value?.name,
  (name) => {
    if (name !== undefined) renameValue.value = name;
  },
);
const openersCopy = shallowRef<Market | null>(null);
watch(read.key, () => (openersCopy.value = null), { flush: 'sync' });
watch(read.phase, (phase) => {
  const opener = props.market;
  if (phase === 'failed' && !openersCopy.value && opener && opener.id === read.key.value) {
    openersCopy.value = opener;
  }
});
const marketData = computed(() => read.data.value ?? openersCopy.value);
const loading = computed(() => read.phase.value === 'loading' && !marketData.value);
const errorMessage = computed(() =>
  read.phase.value === 'failed' || read.phase.value === 'refresh_failed' ? read.sentence.value : '',
);
const shownName = computed(() => marketData.value?.name ?? props.market?.name ?? '');

async function rereadAfterAWrite(isCurrent: () => boolean) {
  if (isCurrent()) await read.reread();
}

const over =
  <T,>(asked: () => T) =>
  () =>
    props.manageOpen ? asked() : null;

const addUser = useDialogSubmit({
  opening: openOn,
  failure: 'The invitation was not sent.',
  says: 'self',
});
const rename = useDialogSubmit({
  opening: openOn,
  failure: 'The name was not changed.',
  says: 'self',
});
const { sentence: addUserSentence } = addUser;
const { sentence: renameSentence } = rename;
const removal = useDialogSubmit({
  opening: over(() => removing.value),
  failure: 'The person was not removed.',
});
const roleChanging = useDialogSubmit({
  opening: over(() => roleChange.value),
  failure: 'The role was not changed.',
  says: 'self',
});
const handOn = useDialogSubmit({
  opening: over(() => (handingOn.value ? props.market?.id : null)),
  failure: 'Ownership was not transferred.',
});
const deletion = useDialogSubmit({
  opening: over(() => (deleteConfirming.value ? props.market?.id : null)),
  failure: 'The market was not deleted.',
});
function emptyInviteFields() {
  newUserEmail.value = '';
  newUserRole.value = MarketRole.Editor;
}

function clearInviteRow() {
  showAddUserForm.value = false;
  inviteSent.value = null;
  emptyInviteFields();
}

watch(
  () => [props.manageOpen, props.market] as const,
  ([open, market]) => {
    if (open && market) {
      renameValue.value = market.name;
      clearInviteRow();
      deleteConfirming.value = false;
      removing.value = null;
      peopleWords.value = '';
      roleChange.value = null;
      handingOn.value = false;
      userError.value = null;
    }
  },
  { immediate: true },
);

function refreshTheOpenMarket(marketId: string | undefined) {
  const store = useMarketStore();
  if (marketId && store.marketId === marketId) void store.refresh();
}

const accessList = computed(() =>
  (marketData.value?.peopleWithAccess ?? []).map((person) => ({
    ...person,
    addingNothing: roleAddingNothing(person),
  })),
);

const PERSON = { one: 'person', many: 'people' };
const findsPerson = (person: PersonWithAccess, words: string) =>
  person.email.toLowerCase().includes(words.toLowerCase());
const keyOfPerson = (person: PersonWithAccess) => person.userId;

function findPerson(email: string) {
  if (accessList.value.length > LIST_FIND_FROM || peopleWords.value) peopleWords.value = email;
}

const refusalWithNoRow = computed(() =>
  userError.value && !accessList.value.some((row) => row.userId === userError.value?.userId)
    ? userError.value
    : null,
);

const organizationLabel = computed(() => marketData.value?.organizationName ?? 'its organization');

const anyThroughOrganization = computed(() => accessList.value.some((row) => row.fromOrganization));

function changeableRoles(role: MarketRole): MarketRole[] {
  return getRolesForChange(marketData.value, role);
}

const grantableRoles = computed(() =>
  GIVEN_ROLES.filter((role) => canManageRoles(marketData.value, role)),
);

const invitations = useInvitationsWaiting({
  key: () => (grantableRoles.value.length ? read.key.value : null),
  fetch: fetchMarketInvitations,
  withdraw: withdrawMarketInvitation,
  ended: rereadAfterAWrite,
});
watch(
  () => [props.manageOpen, props.market] as const,
  ([open, market]) => {
    if (open && market) invitations.reset();
  },
  { immediate: true },
);
const mayWithdraw = (invitation: SentInvitation<MarketInvitationRole>) =>
  canManageRoles(marketData.value, invitation.role);

const canHandOn = computed(() => mayTake(marketData.value, MarketAction.HandOnMarket));

const anyoneToHandOnTo = computed(() =>
  accessList.value.some((person) => !isTheReader(person.email)),
);

const canDelete = computed(() => mayTake(marketData.value, MarketAction.DeleteMarket));

const rowLabels = computed(() =>
  Object.fromEntries((marketData.value?.permissionTable ?? []).map((row) => [row.id, row.label])),
);

const canReadHistory = computed(() => mayTake(marketData.value, MarketAction.ReadHistory));

const renameRefusal = computed(() => actionRefusal(marketData.value, MarketAction.ChangeSetup));

async function handleAddUser() {
  const email = newUserEmail.value.trim();
  const market = marketData.value;
  const marketId = read.key.value;
  if (!market || !marketId || !email) return;
  const role = newUserRole.value;
  inviteSent.value = null;
  await addUser.submit(
    async (isCurrent) => {
      const sent = await inviteToMarket(marketId, email, role);
      await invitations.reread(isCurrent);
      return saidOf(sent, email);
    },
    {
      done: (sent) => {
        emptyInviteFields();
        inviteSent.value = sent;
        userError.value = null;
        changesMade.value++;
      },
    },
  );
}

watch(
  addUserSentence,
  (sentence) => {
    if (sentence) addUserErrorLine.value?.scrollIntoView?.({ block: 'nearest' });
  },
  { flush: 'post' },
);

function askToRemove(person: PersonWithAccess) {
  if (!marketData.value) return;
  removing.value = {
    userId: person.userId,
    ...marketRemoval(person, marketData.value.name, organizationLabel.value),
  };
}

function cancelRemove() {
  removing.value = null;
}

async function handleRemoveUser() {
  const target = removing.value;
  const market = marketData.value;
  const marketId = read.key.value;
  if (!market || !marketId || !target) return;
  await removal.submit(
    async (isCurrent) => {
      userError.value = null;
      try {
        await api.delete(
          `/markets/${encodeURIComponent(marketId)}/roles/${encodeURIComponent(target.userId)}`,
        );
      } catch (err) {
        if (getApiErrorStatus(err) !== 404) {
          if (isMarketChanged(err)) await rereadAfterAWrite(isCurrent);
          throw err;
        }
      }
      await rereadAfterAWrite(isCurrent);
    },
    {
      done: async () => {
        changesMade.value++;
        removing.value = null;
        await nextTick();
        peopleList.value?.focus();
      },
    },
  );
}

function askToChangeRole(person: PersonWithAccess, select: HTMLSelectElement) {
  const role = select.value as MarketRole;
  if (!marketData.value || role === person.role) return;
  userError.value = null;
  select.focus();
  roleChange.value = {
    userId: person.userId,
    email: person.email,
    held: person.role,
    role,
    select,
    ...marketRoleChange(
      person,
      role,
      marketData.value.name,
      marketData.value.permissionTable ?? [],
    ),
  };
}

function cancelRoleChange() {
  if (!roleChange.value) return;
  roleChange.value.select.value = roleChange.value.held;
  roleChange.value = null;
}

async function handleRoleChange() {
  const target = roleChange.value;
  const market = marketData.value;
  const marketId = read.key.value;
  if (!market || !marketId || !target) return;
  await roleChanging.submit(
    async (isCurrent) => {
      let refusal = '';
      try {
        await api.put(
          `/markets/${encodeURIComponent(marketId)}/roles/${encodeURIComponent(target.userId)}`,
          { role: target.role },
        );
      } catch (err) {
        refusal = getApiErrorMessage(err, 'The role was not changed.');
      }
      await rereadAfterAWrite(isCurrent);
      return refusal;
    },
    {
      done: async (refusal) => {
        if (refusal) {
          target.select.value = target.held;
          userError.value = { userId: target.userId, email: target.email, message: refusal };
        } else {
          changesMade.value++;
        }
        roleChange.value = null;
        await nextTick();
        if (target.select.isConnected) return;
        peopleList.value?.focus();
        if (userError.value && !refusalWithNoRow.value) findPerson(target.email);
      },
    },
  );
}

const renameAllowed = computed(() => marketData.value?.phase === MarketPhase.Draft);

async function handleRename() {
  const market = marketData.value;
  const marketId = read.key.value;
  const name = renameValue.value.trim();
  if (!market || !marketId || name === market.name) return;
  await rename.submit(
    async (isCurrent) => {
      try {
        await api.put(`/markets/${encodeURIComponent(marketId)}/name`, { name });
      } catch (err) {
        if (isMarketChanged(err)) await rereadAfterAWrite(isCurrent);
        throw err;
      }
      await rereadAfterAWrite(isCurrent);
    },
    {
      done: () => {
        changesMade.value++;
        refreshTheOpenMarket(marketId);
      },
      late: (answer) => {
        if (answer.ok) refreshTheOpenMarket(marketId);
      },
    },
  );
}

function askToHandOn() {
  handingOn.value = true;
}

function cancelHandOn() {
  handingOn.value = false;
}

async function handleHandOn(userId: string) {
  const market = marketData.value;
  const marketId = read.key.value;
  if (!market || !marketId) return;
  await handOn.submit(
    async (isCurrent) => {
      try {
        await api.post(`/markets/${encodeURIComponent(marketId)}/hand-on`, { userId });
      } catch (err) {
        if (isMarketChanged(err) || getApiErrorStatus(err) === 400)
          await rereadAfterAWrite(isCurrent);
        throw err;
      }
      await rereadAfterAWrite(isCurrent);
    },
    {
      done: async () => {
        changesMade.value++;
        refreshTheOpenMarket(marketId);
        handingOn.value = false;
        await nextTick();
        peopleList.value?.focus();
      },
      late: (answer) => {
        if (answer.ok) refreshTheOpenMarket(marketId);
      },
    },
  );
}

const publicPages = computed(() => {
  const market = marketData.value;
  if (!market || !hasVendorPage(market)) return '';
  return 'Its market page and vendor page will stop working for anyone who has the links.';
});

async function handleDeleteConfirm() {
  const market = marketData.value;
  const marketId = read.key.value;
  if (!market || !marketId) return;
  await deletion.submit(() => api.delete(`/markets/${encodeURIComponent(marketId)}`), {
    done: () => {
      deleteConfirming.value = false;
      emit('manageClose');
    },
  });
}

function handleDeleteCancel() {
  deleteConfirming.value = false;
}

function handleTableChanged(table: PermissionTableRow[]) {
  const marketId = read.key.value;
  if (marketId) read.adopt(marketId, (market) => ({ ...market, permissionTable: table }));
  if (openersCopy.value) openersCopy.value = { ...openersCopy.value, permissionTable: table };
  changesMade.value++;
}

const addUserButton = ref<HTMLButtonElement | null>(null);
const addUserInput = ref<HTMLInputElement | null>(null);

async function openAddUser() {
  showAddUserForm.value = true;
  await nextTick();
  addUserInput.value?.focus();
}

async function closeAddUser() {
  clearInviteRow();
  addUser.edit();
  await nextTick();
  addUserButton.value?.focus();
}
</script>

<template>
  <AppDialog
    :open="manageOpen"
    title="Manage market"
    testid="manage-market"
    size="wide"
    scroll="body"
    :error="errorMessage"
    :submission="[addUser, rename]"
    @close="emit('manageClose')"
  >
    <p v-if="shownName" class="market-name">{{ shownName }}</p>

    <p v-if="loading" class="empty-state">Loading…</p>
    <div v-else-if="marketData" class="content">
      <section class="section">
        <h3 id="manage-market-people-heading">Users with access</h3>
        <div
          ref="peopleList"
          class="users-list"
          role="group"
          aria-labelledby="manage-market-people-heading"
          tabindex="-1"
          data-testid="manage-market-people"
        >
          <ListFrame
            v-model:words="peopleWords"
            :items="accessList"
            :finds="findsPerson"
            :itemKey="keyOfPerson"
            :noun="PERSON"
            findLabel="Find in users with access"
            testid="manage-market-access"
          >
            <template #row="{ item: row }">
              <div class="user-entry" data-testid="manage-market-person">
                <div class="user-card">
                  <span class="user-email" data-testid="manage-market-person-email"
                    ><EmailAddress :words="row.email"
                  /></span>
                  <span
                    v-if="row.fromOrganization || !changeableRoles(row.role).length"
                    class="role-badge"
                    :class="`role-${row.role}`"
                    data-testid="manage-market-role"
                  >
                    {{ roleWords(row, organizationLabel) }}
                  </span>
                  <select
                    v-else
                    :value="row.role"
                    :name="`role-${row.userId}`"
                    :aria-label="`${row.email}'s role`"
                    class="field field--select role-select"
                    data-testid="manage-market-role-select"
                    @keydown="openInsteadOfStepping"
                    @change="askToChangeRole(row, $event.target as HTMLSelectElement)"
                  >
                    <option :value="row.role">{{ getRoleDisplayName(row.role) }}</option>
                    <option v-for="r in changeableRoles(row.role)" :key="r" :value="r">
                      {{ getRoleDisplayName(r) }}
                    </option>
                  </select>
                  <button
                    v-if="!row.fromOrganization && canManageRoles(marketData, row.role)"
                    type="button"
                    class="btn btn--secondary btn--destructive"
                    data-testid="manage-market-remove-user-button"
                    @click="askToRemove(row)"
                  >
                    Remove<span class="visually-hidden"> {{ row.email }}</span>
                  </button>
                  <div v-if="row.addingNothing" class="user-also">
                    <p class="user-also-text" data-testid="manage-market-also">
                      {{ alsoWords(row, organizationLabel) }}
                    </p>
                    <button
                      v-if="canManageRoles(marketData, row.addingNothing)"
                      type="button"
                      class="btn btn--secondary btn--destructive"
                      data-testid="manage-market-remove-user-button"
                      @click="askToRemove(row)"
                    >
                      Remove<span class="visually-hidden">
                        {{ getRoleDisplayName(row.addingNothing) }} on this market</span
                      >
                    </button>
                  </div>
                </div>
                <p
                  v-if="userError?.userId === row.userId"
                  class="form-error"
                  data-testid="manage-market-user-error"
                >
                  {{ userError.message }}
                </p>
              </div>
            </template>
          </ListFrame>
          <p v-if="refusalWithNoRow" class="form-error" data-testid="manage-market-user-error">
            {{ refusalWithNoRow.email }}: {{ refusalWithNoRow.message }}
          </p>
        </div>
        <p
          v-if="anyThroughOrganization"
          class="form-hint organization-people"
          data-testid="manage-market-organization-people"
        >
          Organization admins and members are managed in
          <RouterLink
            v-if="marketData.inOrganization && marketData.organizationId"
            :to="{ name: 'organizations', query: { manage: marketData.organizationId } }"
            >Manage organization</RouterLink
          ><template v-else>Manage organization</template>.
        </p>
        <InvitationsWaiting
          :waiting="invitations"
          kind="market"
          :mayWithdraw="mayWithdraw"
          :open="manageOpen"
          testid="manage-market"
          :focusWhenNoneLeft="peopleList"
          @withdrawn="changesMade++"
        />
        <button
          v-if="grantableRoles.length && !showAddUserForm"
          type="button"
          class="btn btn--secondary"
          ref="addUserButton"
          data-testid="manage-market-add-user-button"
          @click="openAddUser"
        >
          Invite someone
        </button>
        <form v-if="showAddUserForm" class="add-user-form" @submit.prevent="handleAddUser">
          <div class="add-org-row">
            <input
              ref="addUserInput"
              v-model="newUserEmail"
              type="email"
              name="email"
              autocomplete="off"
              placeholder="Email address"
              aria-label="Email of the person to invite"
              class="field"
              data-testid="manage-market-add-user-input"
            />
            <select
              v-model="newUserRole"
              name="role"
              aria-label="Their role"
              class="field field--select"
              data-testid="manage-market-add-user-select"
            >
              <option v-for="r in grantableRoles" :key="r" :value="r">
                {{ getRoleDisplayName(r) }}
              </option>
            </select>
            <button
              type="submit"
              class="btn btn--primary"
              :disabled="!newUserEmail.trim()"
              data-testid="manage-market-add-user-submit"
            >
              Send invitation
            </button>
            <button
              type="button"
              class="btn btn--secondary"
              data-testid="manage-market-add-user-cancel"
              @click="closeAddUser"
            >
              Cancel
            </button>
          </div>
          <p class="form-hint" data-testid="manage-market-add-user-hint">
            They get an email, and join once they accept it signed in with this address.
          </p>
          <p
            v-if="addUserSentence"
            ref="addUserErrorLine"
            class="form-error"
            data-testid="manage-market-add-user-error"
          >
            {{ addUserSentence }}
          </p>
          <InvitationSent :sent="inviteSent" testid="manage-market-add-user" />
        </form>
      </section>

      <MarketPermissions
        v-if="marketData.permissionTable?.length"
        :market="marketData"
        @changed="handleTableChanged"
        @market-changed="read.reread()"
      />
      <HistorySection v-if="canReadHistory" :key="marketData.id" testid="manage-market-history">
        <MarketHistory
          :market-id="marketData.id"
          :row-labels="rowLabels"
          :path="intakeModeOf(marketData)"
          :changes-made="changesMade"
          :questions="marketData.rejectionQuestions ?? []"
          :fields="marketData.applicationForm?.fields ?? []"
        />
      </HistorySection>

      <section class="section">
        <h3>Organization</h3>
        <p class="org-line" data-testid="manage-market-organization">
          <template v-if="marketData.organizationName">
            Belongs to <strong>{{ marketData.organizationName }}</strong>. Its admins run it; its
            members can view it.
          </template>
          <template v-else>Belongs to no organization you can see.</template>
        </p>
      </section>

      <section class="section">
        <h3>Rename market</h3>
        <p v-if="renameRefusal" class="form-hint" data-testid="manage-market-rename-refused">
          {{ renameRefusal }}
        </p>
        <p v-else-if="!renameAllowed" class="form-hint" data-testid="manage-market-rename-fixed">
          This market's public web address comes from its name, and it has already been shared, so
          its name can no longer change.
        </p>
        <form v-else class="rename-row" @submit.prevent="handleRename">
          <input
            v-model="renameValue"
            name="name"
            autocomplete="off"
            class="field"
            maxlength="100"
            aria-label="Market name"
            data-testid="manage-market-rename-input"
          />
          <button
            type="submit"
            class="btn btn--primary"
            :disabled="!renameValue.trim() || renameValue.trim() === marketData.name"
            data-testid="manage-market-rename-save-button"
          >
            Save
          </button>
        </form>
        <p v-if="renameSentence" class="form-error" data-testid="manage-market-rename-error">
          {{ renameSentence }}
        </p>
      </section>

      <section v-if="canHandOn" class="section" data-testid="manage-market-hand-on">
        <h3>Transfer ownership</h3>
        <template v-if="anyoneToHandOnTo">
          <p class="section-line" data-testid="manage-market-hand-on-line">
            Make someone with access its Owner. You stay on it as an Admin.
          </p>
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="manage-market-hand-on-button"
            @click="askToHandOn"
          >
            Transfer ownership
          </button>
        </template>
        <p v-else class="section-line" data-testid="manage-market-hand-on-nobody">
          Nobody else has access to this market yet. Invite someone under Users with access first.
        </p>
      </section>

      <section v-if="canDelete" class="section danger-section">
        <h3>Delete market</h3>
        <button
          type="button"
          class="btn btn--destructive"
          data-testid="manage-market-delete-button"
          @click="deleteConfirming = true"
        >
          Delete market
        </button>
      </section>
    </div>
  </AppDialog>

  <AppDialog
    :open="manageOpen && !!removing"
    :title="removing?.title ?? ''"
    testid="manage-market-remove"
    destructive
    confirm-label="Remove"
    :submission="removal"
    @close="cancelRemove"
    @submit="handleRemoveUser"
  >
    <p class="confirm-text">
      <span data-testid="manage-market-remove-consequence">{{ removing?.loses }}</span>
      <template v-if="removing?.keeps">
        {{ ' ' }}<span data-testid="manage-market-remove-keeps">{{ removing.keeps }}</span>
      </template>
    </p>
  </AppDialog>

  <AppDialog
    :open="manageOpen && !!roleChange"
    :title="roleChange?.title ?? ''"
    testid="manage-market-role-change"
    scroll="body"
    confirm-label="Change role"
    :submission="roleChanging"
    @close="cancelRoleChange"
    @submit="handleRoleChange"
  >
    <template v-if="roleChange">
      <p class="confirm-text" data-testid="manage-market-role-change-was">{{ roleChange.was }}</p>
      <div :data-testid="`manage-market-role-change-${roleChange.kind}`">
        <p class="confirm-text">{{ roleChange.lead }}</p>
        <ul v-if="roleChange.rows.length" class="role-change-rows">
          <li v-for="label in roleChange.rows" :key="label">{{ label }}</li>
        </ul>
      </div>
    </template>
  </AppDialog>

  <HandOnMarketDialog
    :open="manageOpen && handingOn && !!marketData"
    :market-name="marketData?.name ?? 'this market'"
    :people="accessList"
    :organization-name="organizationLabel"
    :submission="handOn"
    @close="cancelHandOn"
    @confirm="handleHandOn"
    @choose="handOn.edit()"
  />

  <AppDialog
    :open="manageOpen && deleteConfirming && !!marketData"
    :title="`Delete ${marketData?.name ?? 'this market'}?`"
    testid="manage-market-delete"
    destructive
    confirm-label="Delete market"
    :submission="deletion"
    @close="handleDeleteCancel"
    @submit="handleDeleteConfirm"
  >
    <p class="confirm-text" data-testid="manage-market-delete-consequence">
      This deletes the market with its applications, its assignments, its check-in records and the
      record of who changed what. It cannot be undone.
    </p>
    <p v-if="publicPages" class="confirm-text" data-testid="manage-market-delete-public">
      {{ publicPages }}
    </p>
  </AppDialog>
</template>

<style scoped>
.market-name {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.content {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.section h3 {
  margin: 0 0 var(--space-3);
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.users-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.users-list :deep(.list-frame__rows) {
  gap: var(--space-2);
}

.user-entry {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.user-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
}

.user-email {
  flex: 1;
  min-width: min(100%, 12rem);
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

@media (width <= 640px) {
  .user-email {
    flex-basis: 100%;
  }
}

.user-also {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.user-also-text {
  flex: 1;
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

@media (width <= 640px) {
  .user-also {
    flex-wrap: wrap;
  }

  .user-also-text {
    flex-basis: 100%;
  }
}

.role-badge {
  display: inline-block;
  min-width: 0;
  padding: var(--space-hairline) var(--space-2);
  border-radius: var(--radius-control);
  font-weight: 400;
  font-size: var(--text-xs);
  overflow-wrap: anywhere;
}

.role-select {
  width: auto;
  flex: 0 0 auto;
}

.role-owner {
  background: var(--mm-chip-informational);
  color: var(--mm-blue);
}

.role-admin {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
}

.role-editor,
.role-viewer {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
}

.empty-state {
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
  margin: 0;
}

.add-user-form .form-error {
  scroll-margin-bottom: var(--edge-shade-depth);
}

.add-user-form {
  margin-top: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.add-user-form input.field {
  flex: 1;
  min-width: 0;
}

.add-user-form .field--select {
  width: auto;
  flex: none;
}

@media (width <= 640px) {
  .add-user-form .add-org-row {
    flex-wrap: wrap;
  }

  .add-user-form input.field,
  .add-user-form .field--select {
    flex-basis: 100%;
  }

  .add-user-form .btn--primary {
    margin-left: auto;
  }
}

.org-line,
.section-line {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.section-line + .btn {
  margin-top: var(--space-3);
}

.add-org-row,
.rename-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.form-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-xs);
}

.form-hint {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

.form-hint.organization-people {
  margin-bottom: var(--space-3);
}

.organization-people a {
  color: var(--mm-text-link);
  text-decoration: underline;
}

.danger-section {
  padding-top: var(--space-4);
  border-top: 1px solid var(--mm-border);
}

.confirm-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.role-change-rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
