<script setup lang="ts">
import { computed, nextTick, ref, onMounted, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { type Organization } from '@/assets/types/datatypes';
import { api, getApiErrorMessage } from '@/utils/api';
import { fetchOrganizations } from '@/utils/organizations';
import { getRoleDisplayName } from '@/utils/permissions';
import AppDialog from '@/components/AppDialog.vue';
import ListFrame from '@/components/ListFrame.vue';
import { nameHolds } from '@/utils/marketList';
import type { SummaryFact } from '@/utils/summary';
import SummaryCard from '@/components/SummaryCard.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import ManageOrgOverlay from './ManageOrgOverlay.vue';
import { withoutQueryKey } from '@/utils/routeQuery';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { focusIsLost } from '@/utils/useFocusStaysInside';

const organizations = ref<Organization[]>([]);
const loading = ref(true);
const errorMessage = ref('');
const newOpen = ref(false);

const manageOpen = ref(false);
const manageOrg = ref<Organization | null>(null);
const newOrgName = ref('');
const creation = useDialogSubmit({
  opening: () => newOpen.value,
  failure: 'The organization was not created.',
});

let latestRead = 0;
async function loadOrganizations() {
  const thisRead = ++latestRead;
  try {
    const read = await fetchOrganizations();
    if (thisRead !== latestRead) return;
    organizations.value = read;
    errorMessage.value = '';
  } catch (err) {
    if (thisRead !== latestRead) return;
    errorMessage.value = getApiErrorMessage(err, 'The organizations could not be loaded.');
    organizations.value = [];
  } finally {
    if (thisRead === latestRead) loading.value = false;
  }
}

onMounted(() => {
  loadOrganizations();
});

function retry() {
  loading.value = true;
  void loadOrganizations();
}

const ORGANIZATION = { one: 'organization', many: 'organizations' };
const findsOrganization = (org: Organization, words: string) => nameHolds(org.name, words);
const listState = computed(() =>
  loading.value ? 'loading' : errorMessage.value ? 'failed' : 'ready',
);

function factsFor(org: Organization): SummaryFact[] {
  return [
    { label: 'Markets', value: String(org.marketCount) },
    org.ownerEmail
      ? { label: 'Owner', value: org.ownerEmail }
      : { label: 'Owner', value: 'Not known', missing: true },
  ];
}

async function handleCreateOrg() {
  const name = newOrgName.value.trim();
  if (!name) return;
  await creation.submit(() => api.post('/organizations', { name }), {
    done: async () => {
      newOpen.value = false;
      newOrgName.value = '';
      await loadOrganizations();
    },
    late: (answer) => {
      if (answer.ok) void loadOrganizations();
    },
  });
}

function handleNewClose() {
  newOpen.value = false;
  newOrgName.value = '';
}

const list = ref<HTMLElement | null>(null);
const headingId = useId();

function manageButtonOf(id: string) {
  const buttons = list.value?.querySelectorAll<HTMLElement>('[data-manages]') ?? [];
  return [...buttons].find((button) => button.dataset.manages === id);
}

function handleManage(org: Organization) {
  manageButtonOf(org.id)?.focus();
  manageOrg.value = org;
  manageOpen.value = true;
}

async function handleManageClose() {
  manageOpen.value = false;
  manageOrg.value = null;
  dropManageKey();
  await loadOrganizations();
  await nextTick();
  if (focusIsLost()) list.value?.focus();
}

const route = useRoute();
const router = useRouter();

watch(
  [listState, () => route.query.manage],
  ([state, id]) => {
    if (state !== 'ready' || typeof id !== 'string' || manageOpen.value) return;
    const org = organizations.value.find((o) => o.id === id);
    if (org) handleManage(org);
    else dropManageKey();
  },
  { immediate: true, flush: 'post' },
);

function dropManageKey() {
  if (route.query.manage !== undefined) {
    void router.replace({ query: withoutQueryKey(route.query, 'manage') });
  }
}

function handleManageChanged() {
  loadOrganizations();
}
</script>

<template>
  <div class="organizations-view">
    <div class="header">
      <h1 :id="headingId">Organizations</h1>
      <button class="new-button" @click="newOpen = true" data-testid="organizations-create-button">
        New organization
      </button>
    </div>

    <div ref="list" class="content-block" role="group" :aria-labelledby="headingId" tabindex="-1">
      <ListFrame
        :items="organizations"
        :finds="findsOrganization"
        :item-key="(org) => org.id"
        :noun="ORGANIZATION"
        find-key="search"
        find-label="Find an organization"
        :state="listState"
        testid="organizations-list"
      >
        <template #failed>
          <ReadFailed name="organizations" :message="errorMessage" @retry="retry" />
        </template>
        <template #empty>
          <p class="empty-state">No organizations found</p>
        </template>
        <template #rows="{ rows }">
          <div class="cards-container">
            <SummaryCard
              v-for="org in rows"
              :key="org.id"
              :facts="factsFor(org)"
              data-list-row
              tabindex="-1"
              data-testid="organization-card"
            >
              <template #name>
                <h2 :title="org.name">{{ org.name }}</h2>
              </template>
              <template #badge>
                <span class="badges">
                  <span
                    v-if="org.userRole"
                    class="role-badge"
                    :class="`role-${org.userRole}`"
                    :title="`Your role in this organization`"
                  >
                    {{ getRoleDisplayName(org.userRole) }}
                  </span>
                  <span
                    v-if="!org.approved"
                    class="not-approved"
                    data-testid="organization-not-approved"
                  >
                    Not approved to create markets
                  </span>
                </span>
              </template>
              <template #actions>
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-testid="organizations-manage-button"
                  :data-manages="org.id"
                  @click="handleManage(org)"
                >
                  Manage
                </button>
              </template>
            </SummaryCard>
          </div>
        </template>
      </ListFrame>
    </div>

    <ManageOrgOverlay
      :manageOpen="manageOpen"
      :org="manageOrg"
      @manageClose="handleManageClose"
      @changed="handleManageChanged"
    />

    <AppDialog
      :open="newOpen"
      title="New organization"
      testid="organizations-create"
      confirm-label="Create"
      :confirm-disabled="!newOrgName.trim()"
      :submission="creation"
      @close="handleNewClose"
      @submit="handleCreateOrg"
    >
      <label class="field-label" for="new-org-name">Name</label>
      <input
        id="new-org-name"
        v-model="newOrgName"
        type="text"
        placeholder="e.g. Harbour Makers Collective"
        class="field"
        data-testid="organizations-create-name-input"
      />
    </AppDialog>
  </div>
</template>

<style scoped>
.organizations-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--list-max);
  margin: 0 auto;
  padding: var(--space-8);
}

@media (width <= 640px) {
  .organizations-view {
    padding: var(--space-4);
  }
}

.header {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-3);
  justify-content: space-between;
  align-items: center;
  padding-bottom: var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.header h1 {
  margin: 0;
  font-size: var(--text-xl);
  font-weight: 600;
  color: var(--mm-black);
}

.new-button {
  --focus-border: var(--brand-focus);
  /* stylelint-disable-next-line declaration-property-value-allowed-list -- less the border's width, not spacing: the button stays the size it was with no line */
  padding: calc(var(--space-2) - 1px) calc(var(--space-6) - 1px);
  background: var(--brand-fill);
  color: var(--brand-ink);
  border: 1px solid var(--brand-edge);
  border-radius: var(--radius-control);
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 400;
  box-shadow: var(--shadow-card);
  white-space: nowrap;
  min-height: var(--target-min);
}

.new-button:hover {
  background: var(--brand-fill-hover);
  box-shadow: var(--shadow-card);
}

.new-button:active {
  background: var(--brand-fill-pressed);
}

.content-block {
  flex: 1;
  padding-top: var(--space-6);
}

.empty-state {
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.cards-container {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.badges {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-1);
  flex-shrink: 0;
}

.not-approved {
  font-size: var(--text-xs);
  color: var(--mm-text-yellow);
  text-align: right;
}

@container (width < 45rem) {
  .not-approved {
    max-inline-size: 8.5rem;
  }
}

.role-badge {
  display: inline-block;
  padding: var(--space-hairline) var(--space-2);
  border-radius: var(--radius-control);
  font-weight: 400;
  font-size: var(--text-xs);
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
</style>
