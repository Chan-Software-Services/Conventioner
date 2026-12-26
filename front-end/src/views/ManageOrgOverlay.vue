<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch, type Ref } from 'vue';
import {
  type Organization,
  type OrganizationPerson,
  type OrganizationRoleType,
  type PermissionTableRow,
  type SentInvitation,
} from '@/assets/types/datatypes';
import { api, getApiErrorStatus, isOrganizationChanged } from '@/utils/api';
import {
  fetchOrganizations,
  organizationPlaceChange,
  organizationRemoval,
  type OrganizationPlace,
} from '@/utils/organizations';
import {
  fetchOrganizationInvitations,
  inviteToOrganization,
  saidOf,
  withdrawOrganizationInvitation,
  type InviteSaid,
} from '@/utils/invitations';
import { useInvitationsWaiting } from '@/utils/useInvitationsWaiting';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { useServerRead } from '@/utils/useServerRead';
import type { LateAnswer } from '@/utils/useSubmit';
import AppDialog from '@/components/AppDialog.vue';
import DeleteOrgDialog from '@/components/DeleteOrgDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import HistorySection from '@/components/HistorySection.vue';
import InvitationSent from '@/components/InvitationSent.vue';
import InvitationsWaiting from '@/components/InvitationsWaiting.vue';
import ListFrame from '@/components/ListFrame.vue';
import OrganizationHistory from '@/components/OrganizationHistory.vue';
import OrganizationPermissions from '@/components/OrganizationPermissions.vue';

const props = defineProps<{
  manageOpen: boolean;
  org: Organization | null;
}>();

const emit = defineEmits<{
  manageClose: [];
  changed: [];
}>();

const renameValue = ref('');
const showAddAdminForm = ref(false);
const showAddMemberForm = ref(false);
const newAdminEmail = ref('');
const newMemberEmail = ref('');
const addAdminErrorLine = ref<HTMLElement | null>(null);
const addMemberErrorLine = ref<HTMLElement | null>(null);
const adminInviteSent = ref<InviteSaid | null>(null);
const memberInviteSent = ref<InviteSaid | null>(null);
const deleteConfirming = ref(false);
const changesMade = ref(0);
const removing = ref<{
  userId: string;
  place: 'admins' | 'members';
  title: string;
  loses: string;
} | null>(null);
const placing = ref<{
  userId: string;
  from: OrganizationPlace;
  to: OrganizationPlace;
  title: string;
  text: string;
  confirmLabel: string;
} | null>(null);
const dialog = ref<InstanceType<typeof AppDialog> | null>(null);
const adminsList = ref<HTMLElement | null>(null);
const membersList = ref<HTMLElement | null>(null);
const adminWords = ref('');
const memberWords = ref('');

const ADMIN = { one: 'admin', many: 'admins' };
const MEMBER = { one: 'member', many: 'members' };
const findsPerson = (person: OrganizationPerson, words: string) =>
  person.email.toLowerCase().includes(words.toLowerCase());
const keyOfPerson = (person: OrganizationPerson) => person.userId;

const openOn = () => (props.manageOpen ? (props.org?.id ?? null) : null);

class NotListed extends Error {}

const UNREAD = 'Could not re-read the organization';

async function readOrganization(id: string): Promise<Organization> {
  const found = (await fetchOrganizations()).find((candidate) => candidate.id === id);
  if (!found) throw new NotListed();
  return found;
}

const read = useServerRead<string, Organization>(openOn, readOrganization, {
  failure: UNREAD,
  missing: (error) => error instanceof NotListed,
});
const openedCopy = shallowRef<Organization | null>(null);
const orgData = computed(() => {
  if (read.phase.value === 'missing') return null;
  const copy = openedCopy.value;
  return read.data.value ?? (copy && copy.id === read.key.value ? copy : null);
});
const firstReadFailed = ref(false);
const readingWhatWasSaved = ref(false);
watch(
  read.key,
  () => {
    firstReadFailed.value = false;
    readingWhatWasSaved.value = false;
  },
  { flush: 'sync' },
);
watch(read.phase, (phase) => {
  if (phase === 'failed') firstReadFailed.value = true;
});
const peopleState = computed(() =>
  read.phase.value === 'loading' && !firstReadFailed.value ? 'loading' : 'ready',
);
const errorMessage = computed(() => {
  const phase = read.phase.value;
  if (phase === 'missing') return 'You are no longer in this organization, or it has been deleted.';
  if (phase !== 'failed' && phase !== 'refresh_failed') return '';
  const said = read.sentence.value;
  return said === UNREAD && readingWhatWasSaved.value
    ? 'Saved, but could not re-read the organization'
    : said;
});
watch(read.phase, async (phase, before) => {
  if (before !== 'loading' || (phase !== 'ready' && phase !== 'missing')) return;
  await nextTick();
  if (props.manageOpen && document.activeElement === document.body) {
    await dialog.value?.focusInside();
  }
});
watch(
  () => orgData.value?.name,
  (name) => {
    if (name !== undefined) renameValue.value = name;
  },
);
const over =
  <T,>(asked: () => T) =>
  () =>
    props.manageOpen ? asked() : null;

const addAdmin = useDialogSubmit({
  opening: openOn,
  failure: 'The invitation was not sent.',
  says: 'self',
});
const addMember = useDialogSubmit({
  opening: openOn,
  failure: 'The invitation was not sent.',
  says: 'self',
});
const rename = useDialogSubmit({
  opening: openOn,
  failure: 'The name was not changed.',
  says: 'self',
});
const { sentence: addAdminSentence } = addAdmin;
const { sentence: addMemberSentence } = addMember;
const { sentence: renameSentence } = rename;
const removal = useDialogSubmit({
  opening: over(() => removing.value),
  failure: 'The person was not removed.',
});
const placeChange = useDialogSubmit({
  opening: over(() => placing.value),
  failure: 'Their place was not changed.',
});
const invitations = useInvitationsWaiting({
  key: () => (props.manageOpen && canManage() ? (orgData.value?.id ?? null) : null),
  fetch: fetchOrganizationInvitations,
  withdraw: withdrawOrganizationInvitation,
  ended: rereadAfterAWrite,
});
function clearAddAdmin() {
  showAddAdminForm.value = false;
  newAdminEmail.value = '';
  adminInviteSent.value = null;
}

function clearAddMember() {
  showAddMemberForm.value = false;
  newMemberEmail.value = '';
  memberInviteSent.value = null;
}

watch(
  () => [props.manageOpen, props.org] as const,
  ([open, org]) => {
    openedCopy.value = open ? org : null;
    if (open && org) {
      renameValue.value = org.name;
      clearAddAdmin();
      clearAddMember();
      deleteConfirming.value = false;
      removing.value = null;
      placing.value = null;
      invitations.reset();
      adminWords.value = '';
      memberWords.value = '';
    }
  },
  { immediate: true },
);

function canManage(): boolean {
  const role = orgData.value?.userRole;
  return role === 'owner' || role === 'admin';
}

function isOwner(): boolean {
  return orgData.value?.userRole === 'owner';
}

const mayWithdraw = (invitation: SentInvitation<OrganizationPlace>) =>
  isOwner() || invitation.role === 'member';

async function rereadAfterAWrite(isCurrent: () => boolean, saved = false): Promise<void> {
  if (!isCurrent()) return;
  readingWhatWasSaved.value = saved;
  await read.reread();
}

function showChange(change: (org: Organization) => Organization) {
  const id = read.key.value;
  if (!id || !openedCopy.value) return;
  openedCopy.value = change(openedCopy.value);
  read.adopt(id, change);
  if (!read.data.value) void read.reread();
}

function changeLanded(current: boolean): void {
  if (current) changesMade.value++;
  emit('changed');
}

function lateAnswer(answer: LateAnswer<unknown>): void {
  if (answer.ok) emit('changed');
}

async function readAgainIfChanged(err: unknown, isCurrent: () => boolean): Promise<void> {
  if (!isOrganizationChanged(err)) return;
  await rereadAfterAWrite(isCurrent);
  changeLanded(isCurrent());
}

const addAdminButton = ref<HTMLButtonElement | null>(null);
const addAdminInput = ref<HTMLInputElement | null>(null);
const addMemberButton = ref<HTMLButtonElement | null>(null);
const addMemberInput = ref<HTMLInputElement | null>(null);

async function openAddAdmin() {
  addAdmin.edit();
  showAddAdminForm.value = true;
  await nextTick();
  addAdminInput.value?.focus();
}

async function closeAddAdmin() {
  clearAddAdmin();
  addAdmin.edit();
  await nextTick();
  addAdminButton.value?.focus();
}

async function openAddMember() {
  addMember.edit();
  showAddMemberForm.value = true;
  await nextTick();
  addMemberInput.value?.focus();
}

async function closeAddMember() {
  clearAddMember();
  addMember.edit();
  await nextTick();
  addMemberButton.value?.focus();
}

function defaultsChanged(table: PermissionTableRow[]) {
  showChange((org) => ({ ...org, defaultPermissionTable: table }));
  changesMade.value++;
  emit('changed');
}

async function handleRename() {
  const org = orgData.value;
  const name = renameValue.value.trim();
  if (!org || name === org.name) return;
  await rename.submit(() => api.put(`/organizations/${encodeURIComponent(org.id)}`, { name }), {
    done: () => {
      showChange((shown) => ({ ...shown, name }));
      changeLanded(true);
    },
    late: lateAnswer,
  });
}

function showsRefusal(sentence: Ref<string>, line: Ref<HTMLElement | null>) {
  watch(
    sentence,
    (said) => {
      if (said) line.value?.scrollIntoView?.({ block: 'nearest' });
    },
    { flush: 'post' },
  );
}
showsRefusal(addAdminSentence, addAdminErrorLine);
showsRefusal(addMemberSentence, addMemberErrorLine);

async function invite(place: OrganizationPlace) {
  const inviting = place === 'admin' ? addAdmin : addMember;
  const field = place === 'admin' ? newAdminEmail : newMemberEmail;
  const said = place === 'admin' ? adminInviteSent : memberInviteSent;
  const email = field.value.trim();
  const org = orgData.value;
  if (!org || !email) return;
  said.value = null;
  await inviting.submit(
    async (isCurrent) => {
      const sent = await inviteToOrganization(org.id, email, place);
      await invitations.reread(isCurrent);
      return saidOf(sent, email);
    },
    {
      done: (sent) => {
        field.value = '';
        said.value = sent;
        changesMade.value++;
      },
    },
  );
}

const handleAddAdmin = () => invite('admin');
const handleAddMember = () => invite('member');

function askToRemove(userId: string, email: string, place: 'admins' | 'members') {
  if (!orgData.value) return;
  removing.value = { userId, place, ...organizationRemoval(orgData.value, userId, email) };
}

function cancelRemove() {
  removing.value = null;
}

async function handleRemoveUser() {
  const target = removing.value;
  const org = orgData.value;
  if (!org || !target) return;
  await removal.submit(
    async (isCurrent) => {
      try {
        await api.delete(
          `/organizations/${encodeURIComponent(org.id)}/users/${encodeURIComponent(target.userId)}`,
        );
      } catch (err) {
        if (getApiErrorStatus(err) !== 404) {
          await readAgainIfChanged(err, isCurrent);
          throw err;
        }
      }
      await rereadAfterAWrite(isCurrent, true);
    },
    {
      done: async () => {
        changeLanded(true);
        removing.value = null;
        await nextTick();
        (target.place === 'admins' ? adminsList : membersList).value?.focus();
      },
      late: lateAnswer,
    },
  );
}

function askToChangePlace(userId: string, email: string, from: OrganizationPlace) {
  if (!orgData.value) return;
  const to: OrganizationPlace = from === 'admin' ? 'member' : 'admin';
  placing.value = { userId, from, to, ...organizationPlaceChange(orgData.value, email, to) };
}

function cancelPlaceChange() {
  placing.value = null;
}

async function handlePlaceChange() {
  const target = placing.value;
  const org = orgData.value;
  if (!org || !target) return;
  await placeChange.submit(
    async (isCurrent): Promise<OrganizationPlace> => {
      let landedIn: OrganizationPlace = target.to;
      try {
        await api.put(
          `/organizations/${encodeURIComponent(org.id)}/users/${encodeURIComponent(target.userId)}`,
          { place: target.to },
        );
      } catch (err) {
        if (getApiErrorStatus(err) !== 404) {
          await readAgainIfChanged(err, isCurrent);
          throw err;
        }
        landedIn = target.from;
      }
      await rereadAfterAWrite(isCurrent, true);
      return landedIn;
    },
    {
      done: async (landedIn) => {
        changeLanded(true);
        placing.value = null;
        await nextTick();
        (landedIn === 'admin' ? adminsList : membersList).value?.focus();
      },
      late: lateAnswer,
    },
  );
}

function canRemoveUser(userId: string, role: OrganizationRoleType): boolean {
  if (role === 'owner') return false;
  if (!isOwner()) return role === 'member';
  return true;
}

function handleDeleted() {
  emit('changed');
  emit('manageClose');
}
</script>

<template>
  <AppDialog
    ref="dialog"
    :open="manageOpen"
    title="Manage organization"
    testid="manage-org"
    size="wide"
    scroll="body"
    :error="errorMessage"
    :submission="[addAdmin, addMember, rename]"
    @close="emit('manageClose')"
  >
    <template v-if="orgData">
      <p class="org-name">{{ orgData.name }}</p>

      <div class="content">
        <section class="section">
          <h3>Owner</h3>
          <div class="user-card" data-testid="manage-org-person">
            <span class="user-email"
              ><EmailAddress :words="orgData.ownerEmail || 'Unknown'"
            /></span>
            <span class="role-badge role-owner">Owner</span>
          </div>
        </section>

        <section v-if="canManage()" class="section">
          <h3 id="manage-org-admins-heading">Admins</h3>
          <div
            ref="adminsList"
            class="users-list"
            role="group"
            aria-labelledby="manage-org-admins-heading"
            tabindex="-1"
            data-testid="manage-org-admins"
          >
            <ListFrame
              v-model:words="adminWords"
              :state="peopleState"
              :items="orgData.adminPeople"
              :finds="findsPerson"
              :itemKey="keyOfPerson"
              :noun="ADMIN"
              findLabel="Find in admins"
              testid="manage-org-admin-list"
            >
              <template #row="{ item: admin }">
                <div class="user-card" data-testid="manage-org-person">
                  <span class="user-email" data-testid="manage-org-admin-email"
                    ><EmailAddress :words="admin.email"
                  /></span>
                  <span class="role-badge role-admin">Admin</span>
                  <button
                    v-if="isOwner()"
                    type="button"
                    class="btn btn--secondary"
                    data-testid="manage-org-make-member-button"
                    data-dialog-not-first
                    @click="askToChangePlace(admin.userId, admin.email, 'admin')"
                  >
                    Make member<span class="visually-hidden"> {{ admin.email }}</span>
                  </button>
                  <button
                    v-if="isOwner() && canRemoveUser(admin.userId, 'admin')"
                    type="button"
                    class="btn btn--secondary btn--destructive"
                    data-testid="manage-org-remove-user-button"
                    @click="askToRemove(admin.userId, admin.email, 'admins')"
                  >
                    Remove<span class="visually-hidden"> {{ admin.email }}</span>
                  </button>
                </div>
              </template>
              <template #empty>
                <p v-show="!showAddAdminForm">No admins</p>
              </template>
            </ListFrame>
          </div>
          <button
            v-if="isOwner() && !showAddAdminForm"
            type="button"
            class="btn btn--secondary"
            ref="addAdminButton"
            data-testid="manage-org-add-admin-button"
            @click="openAddAdmin"
          >
            Invite admin
          </button>
          <form v-if="showAddAdminForm" class="add-user-form" @submit.prevent="handleAddAdmin">
            <div class="add-org-row">
              <input
                ref="addAdminInput"
                id="manage-org-add-admin-email"
                v-model="newAdminEmail"
                name="admin-email"
                type="email"
                autocomplete="off"
                placeholder="Email address"
                aria-label="Email of the admin to invite"
                class="field"
                data-testid="manage-org-add-admin-input"
              />
              <button
                type="submit"
                class="btn btn--primary"
                :disabled="!newAdminEmail.trim()"
                data-testid="manage-org-add-admin-submit"
              >
                Send invitation
              </button>
              <button
                type="button"
                class="btn btn--secondary"
                data-testid="manage-org-add-admin-cancel"
                @click="closeAddAdmin"
              >
                Cancel
              </button>
            </div>
            <p class="form-hint" data-testid="manage-org-add-admin-hint">
              They get an email, and join once they accept it signed in with this address.
            </p>
            <p
              v-if="addAdminSentence"
              ref="addAdminErrorLine"
              class="form-error"
              data-testid="manage-org-add-admin-error"
            >
              {{ addAdminSentence }}
            </p>
            <InvitationSent :sent="adminInviteSent" testid="manage-org-add-admin" />
          </form>
        </section>

        <section v-if="canManage()" class="section">
          <h3 id="manage-org-members-heading">Members</h3>
          <div
            ref="membersList"
            class="users-list"
            role="group"
            aria-labelledby="manage-org-members-heading"
            tabindex="-1"
            data-testid="manage-org-members"
          >
            <ListFrame
              v-model:words="memberWords"
              :state="peopleState"
              :items="orgData.memberPeople"
              :finds="findsPerson"
              :itemKey="keyOfPerson"
              :noun="MEMBER"
              findLabel="Find in members"
              testid="manage-org-member-list"
            >
              <template #row="{ item: member }">
                <div class="user-card" data-testid="manage-org-person">
                  <span class="user-email" data-testid="manage-org-member-email"
                    ><EmailAddress :words="member.email"
                  /></span>
                  <span class="role-badge role-member">Member</span>
                  <button
                    v-if="isOwner()"
                    type="button"
                    class="btn btn--secondary"
                    data-testid="manage-org-make-admin-button"
                    data-dialog-not-first
                    @click="askToChangePlace(member.userId, member.email, 'member')"
                  >
                    Make admin<span class="visually-hidden"> {{ member.email }}</span>
                  </button>
                  <button
                    v-if="canRemoveUser(member.userId, 'member')"
                    type="button"
                    class="btn btn--secondary btn--destructive"
                    data-testid="manage-org-remove-member-button"
                    @click="askToRemove(member.userId, member.email, 'members')"
                  >
                    Remove<span class="visually-hidden"> {{ member.email }}</span>
                  </button>
                </div>
              </template>
              <template #empty>
                <p v-show="!showAddMemberForm">No members</p>
              </template>
            </ListFrame>
          </div>
          <button
            v-if="!showAddMemberForm"
            type="button"
            class="btn btn--secondary"
            ref="addMemberButton"
            data-testid="manage-org-add-member-button"
            @click="openAddMember"
          >
            Invite member
          </button>
          <form v-if="showAddMemberForm" class="add-user-form" @submit.prevent="handleAddMember">
            <div class="add-org-row">
              <input
                ref="addMemberInput"
                id="manage-org-add-member-email"
                v-model="newMemberEmail"
                name="member-email"
                type="email"
                autocomplete="off"
                placeholder="Email address"
                aria-label="Email of the member to invite"
                class="field"
                data-testid="manage-org-add-member-input"
              />
              <button
                type="submit"
                class="btn btn--primary"
                :disabled="!newMemberEmail.trim()"
                data-testid="manage-org-add-member-submit"
              >
                Send invitation
              </button>
              <button
                type="button"
                class="btn btn--secondary"
                data-testid="manage-org-add-member-cancel"
                @click="closeAddMember"
              >
                Cancel
              </button>
            </div>
            <p class="form-hint" data-testid="manage-org-add-member-hint">
              They get an email, and join once they accept it signed in with this address.
            </p>
            <p
              v-if="addMemberSentence"
              ref="addMemberErrorLine"
              class="form-error"
              data-testid="manage-org-add-member-error"
            >
              {{ addMemberSentence }}
            </p>
            <InvitationSent :sent="memberInviteSent" testid="manage-org-add-member" />
          </form>
        </section>

        <section
          v-if="canManage()"
          v-show="invitations.failed.value || invitations.rows.value.length"
          class="section"
        >
          <InvitationsWaiting
            :waiting="invitations"
            kind="organization"
            :mayWithdraw="mayWithdraw"
            :open="manageOpen"
            testid="manage-org"
            :focusWhenNoneLeft="membersList"
            @withdrawn="changesMade++"
          />
        </section>

        <OrganizationPermissions :key="orgData.id" :org="orgData" @changed="defaultsChanged" />

        <HistorySection :key="orgData.id" testid="manage-org-history">
          <OrganizationHistory :org-id="orgData.id" :changes-made="changesMade" />
        </HistorySection>

        <section v-if="isOwner()" class="section">
          <h3>Rename organization</h3>
          <form class="rename-row" @submit.prevent="handleRename">
            <input
              id="manage-org-rename"
              v-model="renameValue"
              name="organization-name"
              class="field"
              aria-label="Organization name"
              data-testid="manage-org-rename-input"
            />
            <button
              type="submit"
              class="btn btn--primary"
              :disabled="!renameValue.trim() || renameValue.trim() === orgData.name"
              data-testid="manage-org-rename-save-button"
            >
              Save
            </button>
          </form>
          <p v-if="renameSentence" class="form-error" data-testid="manage-org-rename-error">
            {{ renameSentence }}
          </p>
        </section>

        <section v-if="isOwner()" class="section danger-section">
          <h3>Delete organization</h3>
          <button
            type="button"
            class="btn btn--destructive"
            data-testid="manage-org-delete-button"
            @click="deleteConfirming = true"
          >
            Delete organization
          </button>
        </section>
      </div>
    </template>
  </AppDialog>

  <AppDialog
    :open="manageOpen && !!removing"
    :title="removing?.title ?? ''"
    testid="manage-org-remove"
    destructive
    confirm-label="Remove"
    :submission="removal"
    @close="cancelRemove"
    @submit="handleRemoveUser"
  >
    <p class="confirm-text" data-testid="manage-org-remove-consequence">{{ removing?.loses }}</p>
  </AppDialog>

  <AppDialog
    :open="manageOpen && !!placing"
    :title="placing?.title ?? ''"
    testid="manage-org-place-change"
    :confirm-label="placing?.confirmLabel ?? ''"
    :submission="placeChange"
    @close="cancelPlaceChange"
    @submit="handlePlaceChange"
  >
    <p class="confirm-text" data-testid="manage-org-place-change-text">{{ placing?.text }}</p>
  </AppDialog>

  <DeleteOrgDialog
    v-if="orgData"
    :open="deleteConfirming"
    :org-id="orgData.id"
    :org-name="orgData.name"
    @close="deleteConfirming = false"
    @deleted="handleDeleted()"
  />
</template>

<style scoped>
.org-name {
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
  margin-bottom: var(--space-3);
}

.users-list :deep(.list-frame__rows) {
  gap: var(--space-2);
}

.user-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
}

.user-email {
  flex: 1;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

@media (width <= 640px) {
  .user-card {
    flex-wrap: wrap;
  }

  .user-email {
    flex-basis: 100%;
  }
}

.role-badge {
  display: inline-block;
  padding: var(--space-hairline) var(--space-2);
  border-radius: var(--radius-control);
  font-weight: 400;
  font-size: var(--text-xs);
  white-space: nowrap;
}

.role-owner {
  background: var(--mm-chip-informational);
  color: var(--mm-blue);
}

.role-admin {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
}

.role-member {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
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

.add-org-row,
.rename-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.form-hint {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

@media (width <= 640px) {
  .add-org-row {
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .add-org-row .field {
    flex-basis: 100%;
  }
}

.form-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-xs);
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
</style>
