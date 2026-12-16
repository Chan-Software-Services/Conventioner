<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue';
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

const organizations = ref<Organization[]>([]);
const loading = ref(true);
const errorMessage = ref('');
const newOpen = ref(false);

/** Modal: the page behind it goes out of the tab order, not just out of reach of the mouse. */
const manageOpen = ref(false);
const manageOrg = ref<Organization | null>(null);
const newOrgName = ref('');
/**
 * New organization's create (T411): one organization however often Create is pressed, the dialog
 * held until it answers, and a refusal said in the opening it was sent from.
 */
const creation = useDialogSubmit({
  opening: () => newOpen.value,
  failure: 'The organization was not created.',
});

/**
 * Read the list, keeping only the newest read. The page opens with one, and creating or managing an
 * organization reads it again: an older read answering last put back a list without the
 * organization just made. The cards stay on screen while it reads; "Loading" is for the first.
 */
let latestRead = 0;
async function loadOrganizations() {
  const thisRead = ++latestRead;
  errorMessage.value = '';
  try {
    const read = await fetchOrganizations();
    if (thisRead !== latestRead) return;
    organizations.value = read;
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

/** Read again after a read that failed: nothing is on screen, so it says it is loading. */
function retry() {
  loading.value = true;
  void loadOrganizations();
}

/**
 * The cards are a `ListFrame` (T223, L12): "Find an organization" past 12, by name as Markets'
 * search finds a market, its words in the address as `search`, and 50 at a time.
 */
const ORGANIZATION = { one: 'organization', many: 'organizations' };
const findsOrganization = (org: Organization, words: string) => nameHolds(org.name, words);
const listState = computed(() =>
  loading.value ? 'loading' : errorMessage.value ? 'failed' : 'ready',
);

function factsFor(org: Organization): SummaryFact[] {
  return [
    // Counted from the markets themselves, as Remove's confirmation counts them (E38/F15/S01).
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
    // Made after the dialog had gone: the list still shows it.
    late: (answer) => {
      if (answer.ok) void loadOrganizations();
    },
  });
}

function handleNewClose() {
  newOpen.value = false;
  newOrgName.value = '';
}

function handleManage(org: Organization) {
  manageOrg.value = org;
  manageOpen.value = true;
}

function handleManageClose() {
  manageOpen.value = false;
  manageOrg.value = null;
  dropManageKey();
  loadOrganizations();
}

const route = useRoute();
const router = useRouter();

/**
 * Manage organization opened from the address, `?manage=<id>`: Manage market's "Manage
 * organization" points here (E38/F12/S01). It opens once the list holds that organization, and
 * the key goes when the dialog closes, or at once when it names none of the reader's, so a
 * refresh or Back does not open it again.
 */
watch(
  [loading, () => route.query.manage],
  ([stillLoading, id]) => {
    if (stillLoading || typeof id !== 'string' || manageOpen.value) return;
    const org = organizations.value.find((o) => o.id === id);
    if (org) handleManage(org);
    else dropManageKey();
  },
  { immediate: true },
);

function dropManageKey() {
  if (route.query.manage !== undefined) {
    void router.replace({ query: withoutQueryKey(route.query, 'manage') });
  }
}

/**
 * The dialog saved something. Close is no longer how this list finds out (E20/F01/S02): it used
 * to be the ONLY way, which is exactly why every membership change closed the dialog.
 *
 * `manageOrg` is deliberately not re-pointed at the refreshed organization - the dialog reads its
 * own, as it opens and after a change to its people, and replacing the prop underneath it would
 * reset the open add form mid-typing.
 */
function handleManageChanged() {
  loadOrganizations();
}
</script>

<template>
  <div class="organizations-view">
    <div class="header">
      <h1>Organizations</h1>
      <button class="new-button" @click="newOpen = true" data-testid="organizations-create-button">
        New organization
      </button>
    </div>

    <div class="content-block">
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
                  <!-- To all its people, not only its owner: it explains why nobody there can make a
                       market (T832). An approved card says nothing more. -->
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
                <!-- The same Manage as on Markets: it was solid black here and outlined there (bug 43). -->
                <!-- Every one of its people opens it: a member to read its History (E40/F02/S01). -->
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-testid="organizations-manage-button"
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
      <!-- Named by a label, not a placeholder that goes when typing starts (bug 44). -->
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
/* A list column of the list width, centred, growing to its content while the page scrolls
   (E16/F03). It was full-bleed, which is how a market name came to be capped at 320px inside an
   1840px row with 1,455px of the row left empty. */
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

/* "New organization" keeps its label on one line, wrapping under the title only when the two cannot
   share the row (T148: at 390px its label broke onto two lines). */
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
  --focus-border: var(--focus-border-on-fill);
  padding: var(--space-2) var(--space-6);
  background: var(--mm-green);
  color: var(--mm-white);
  border: none;
  border-radius: var(--radius-control);
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 400;
  box-shadow: var(--shadow-card);
  white-space: nowrap;
  min-height: var(--target-min);
}

/* Darker under the pointer, never dimmed (T229): opacity 0.9 took its white words to 3.81:1. */
.new-button:hover {
  background: var(--mm-green-hover);
  box-shadow: var(--shadow-card);
}

/* Pressed a step past its hover, as a `.btn` is: on a phone it is what shows the tap. */
.new-button:active {
  background: var(--mm-green-pressed);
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

/* Two short lines rather than one long one on a narrow card: on a phone the one line took half the
   card and shortened the name beside it to "Unapproved..." (T832). The card's 45rem is the width
   at which it stacks its columns. */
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

/* Opaque chip grounds, so a badge reads the same on a dialog's beige as on white (T79). */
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
