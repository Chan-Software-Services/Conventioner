<script setup lang="ts">
import { MarketAction, mayTake } from '@/utils/marketActions';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { withoutQueryKey } from '@/utils/routeQuery';
import { useRoute, useRouter } from 'vue-router';

import { useOpenMarket } from '@/utils/openMarket';
import { vendorMatches } from '@/utils/vendorIdentity';
import VendorIdentity from '@/components/VendorIdentity.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import NothingAssigned from '@/components/NothingAssigned.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import AddVendorDialog from '@/components/AddVendorDialog.vue';
import ExportVendorsDialog from '@/components/ExportVendorsDialog.vue';
import GiveRolesDialog from '@/components/GiveRolesDialog.vue';
import DiscordRoleReport from '@/components/DiscordRoleReport.vue';
import { hasAssignment } from '@/utils/marketPage';
import ListFrame from '@/components/ListFrame.vue';
import ResultFilterBar from '@/components/ResultFilterBar.vue';
import {
  filterOptions,
  filtersBeside,
  hasPlaceFilter,
  inVendorsShown,
  offeredFilters,
  vendorShown,
  vendorsShownFrom,
  type VendorsShown,
} from '@/utils/resultFilters';
import { statusChip, statusLabel } from '@/utils/verdicts';
import type { ReviewState } from '@/assets/types/datatypes';
import { useMarketStore } from '@/stores/market';
import { useResultFilters } from '@/utils/useResultFilters';
import { signedInEmail } from '@/utils/signedIn';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { NO_FILTERS, vendorsPageSeed, type ExportFilters } from '@/utils/vendorExport';
import { getApiErrorMessage } from '@/utils/api';
import {
  DISCORD_SHOWN,
  checkDiscord,
  checkedAgo,
  discordShownChip,
  discordShownFrom,
  discordShownLabel,
  discordVendors,
  mayCheckDiscord,
} from '@/utils/discordCheck';
import { mayGiveRoles } from '@/utils/discordRoles';

const router = useRouter();
const route = useRoute();

const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);
const assigned = computed(() => hasAssignment(market.value));

const signedOut = ref(!signedInEmail());
watch(marketId, () => (signedOut.value = !signedInEmail()), { flush: 'sync' });

const details = useVendorDetails(
  computed(() => (signedOut.value ? '' : marketId.value)),
  market,
  { lazy: false },
);
const { tableRows, vendorNames, legalNames, isLoading } = details;
const drawer = useVendorDrawer();

const loadError = computed(() => {
  if (signedOut.value) return 'You must be signed in.';
  return isLoading.value ? '' : details.loadError.value;
});

function readAgain(): void {
  const wasSignedOut = signedOut.value;
  signedOut.value = !signedInEmail();
  if (signedOut.value === wasSignedOut) void details.load();
}

const vendors = computed(() => details.rows.value);
const placementsRefused = computed(() => details.loaded.value && !details.placementsRead.value);
const tableVendors = computed(() => vendors.value.filter((v) => v.needsATable));
const isRejected = (v: { reviewState: ReviewState }) => v.reviewState === 'rejected';
const anyRejected = computed(() => vendors.value.some(isRejected));

const shown = computed<VendorsShown>(() => {
  const asked = vendorsShownFrom(route.query.show);
  return asked === 'unassigned' && placementsRefused.value ? null : asked;
});
const onlyUnassigned = computed(() => shown.value === 'unassigned');

function show(choice: VendorsShown): void {
  const next = shown.value === choice ? null : choice;
  void router.replace({
    query: next ? { ...route.query, show: next } : withoutQueryKey(route.query, 'show'),
  });
}

const { filters: addressFilters, setFilter } = useResultFilters();
const filterText = computed(() => addressFilters.value.search);
const offered = computed(() =>
  placementsRefused.value ? [] : filtersBeside('vendors', onlyUnassigned.value),
);
const filters = computed(() => offeredFilters(addressFilters.value, offered.value));
const filterOptionsShown = computed(() => filterOptions(tableRows.value));
const placeFiltered = computed(() => hasPlaceFilter(filters.value));

const discordChecked = computed(() => market.value?.discord?.checkedAt ?? '');
const discordByApplication = computed(() => discordVendors(market.value));
const discordShown = computed(() =>
  discordChecked.value ? discordShownFrom(route.query.discord) : null,
);
const discordCounts = computed(() => {
  const counts = new Map(DISCORD_SHOWN.map((shown) => [shown, 0]));
  for (const v of vendors.value) {
    const shown = discordByApplication.value.get(v.applicationId)?.shown;
    if (shown) counts.set(shown, (counts.get(shown) ?? 0) + 1);
  }
  return counts;
});
function showDiscord(value: string): void {
  const state = discordShownFrom(value);
  void router.replace({
    query: state ? { ...route.query, discord: state } : withoutQueryKey(route.query, 'discord'),
  });
}

const mayCheck = computed(() => mayCheckDiscord(market.value));
const checking = ref(false);
const checkError = ref('');
async function runCheck(): Promise<void> {
  checking.value = true;
  checkError.value = '';
  try {
    await checkDiscord(marketId.value);
    await useMarketStore().refresh();
  } catch (err) {
    checkError.value = getApiErrorMessage(err, 'Discord could not be checked. Try again.');
    void useMarketStore().refresh();
  } finally {
    checking.value = false;
  }
}

const mayGive = computed(() => assigned.value && mayGiveRoles(market.value));
const giving = ref(false);
const runningRoles = ref(false);
const seatedCount = computed(() =>
  placementsRefused.value ? null : vendors.value.filter((v) => v.assignedDateCount > 0).length,
);
const roleRun = computed(() => market.value?.discord?.roleRun ?? null);
const offeredMatches = computed(
  () =>
    new Set(
      [...discordByApplication.value]
        .filter(([, vendor]) => vendor.shown === 'possible_match')
        .map(([applicationId]) => applicationId),
    ),
);
const addressesById = computed(
  () => new Map(vendors.value.map((v) => [v.applicationId, v.displayEmail])),
);
function rolesGiven(): void {
  giving.value = false;
  runningRoles.value = false;
  void useMarketStore().refresh();
}
function rolesRefused(): void {
  runningRoles.value = false;
  void useMarketStore().refresh();
}

const now = ref(Date.now());
let ageing: ReturnType<typeof setInterval> | null = null;
onMounted(() => (ageing = setInterval(() => (now.value = Date.now()), 10_000)));
onUnmounted(() => {
  if (ageing) clearInterval(ageing);
});
const checkedWords = computed(() =>
  discordChecked.value
    ? checkedAgo(discordChecked.value, Math.max(now.value, Date.parse(discordChecked.value)))
    : '',
);

const anyAdded = computed(() => filteredVendors.value.some((v) => v.added));

const filteredVendors = computed(() => {
  const listed = vendors.value.filter(
    (v) =>
      inVendorsShown({ needsATable: v.needsATable, rejected: isRejected(v) }, shown.value) &&
      vendorShown(v.assignmentsByDate, filters.value, {
        onlyUnassigned: onlyUnassigned.value,
        isAssigned: v.isAssigned,
      }) &&
      (!discordShown.value ||
        discordByApplication.value.get(v.applicationId)?.shown === discordShown.value),
  );
  const term = filterText.value.trim();
  if (!term) return listed;
  return listed.filter((v) => vendorMatches(term, v.email, vendorNames.value, legalNames.value));
});

const listFilterKey = computed(() =>
  JSON.stringify([shown.value, filters.value, discordShown.value, filterText.value.trim()]),
);

const adding = ref(false);
const canAdd = computed(
  () => mayTake(market.value, MarketAction.AddVendor) && !market.value?.addingVendorsReason,
);
async function vendorAdded(email: string): Promise<void> {
  adding.value = false;
  void useMarketStore().refresh();
  await details.load();
  drawer.open(email);
}

const exporting = ref(false);
const mayExport = computed(() => mayTake(market.value, MarketAction.ExportCsv));
const exportSeed = ref<ExportFilters>(NO_FILTERS);
function openExport(): void {
  exportSeed.value = vendorsPageSeed({
    shown: shown.value,
    filters: filters.value,
    search: filterText.value,
    discord: discordShown.value,
  });
  exporting.value = true;
}

const totalVendorCount = computed(() => vendors.value.length);
const tableVendorCount = computed(() => tableVendors.value.length);
const assignedVendorCount = computed(() => tableVendors.value.filter((v) => v.isAssigned).length);
</script>

<template>
  <div class="vendors-view">
    <MarketFrame :market="market" @retry="readAgain">
      <template #pinned>
        <div v-if="market" class="vendors-toolbar">
          <label class="filter-label" for="vendor-filter">Search vendors</label>
          <input
            id="vendor-filter"
            :value="filterText"
            type="search"
            placeholder="Filter by name or email…"
            autocomplete="off"
            class="filter-input"
            data-testid="vendors-search-input"
            @input="setFilter('search', ($event.target as HTMLInputElement).value)"
          />
          <div
            v-if="assigned && (!placementsRefused || anyRejected)"
            class="vendors-shown"
            role="group"
            aria-label="Show only"
            data-testid="vendors-shown"
          >
            <button
              v-if="!placementsRefused"
              type="button"
              class="btn btn--secondary btn--compact"
              :aria-pressed="onlyUnassigned"
              data-words="Unassigned only &times;"
              data-testid="vendors-filter-unassigned"
              @click="show('unassigned')"
            >
              Unassigned only<span v-if="onlyUnassigned" aria-hidden="true"> &times;</span>
            </button>
            <button
              v-if="anyRejected"
              type="button"
              class="btn btn--secondary btn--compact"
              :aria-pressed="shown === 'rejected'"
              data-words="Rejected only &times;"
              data-testid="vendors-filter-rejected"
              @click="show('rejected')"
            >
              Rejected only<span v-if="shown === 'rejected'" aria-hidden="true"> &times;</span>
            </button>
          </div>
          <button
            v-if="mayExport"
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="vendors-export-button"
            @click="openExport"
          >
            Export
          </button>
          <button
            v-if="canAdd"
            type="button"
            class="btn btn--primary btn--compact"
            data-testid="vendors-add-button"
            @click="adding = true"
          >
            Add a vendor
          </button>
          <div class="summary-line" data-testid="vendors-summary">
            <template v-if="placeFiltered || shown || discordShown || filterText.trim()">
              <span class="summary-strong">{{ filteredVendors.length }}</span>
              of
              <span class="summary-strong">{{ totalVendorCount }}</span>
              vendors shown
            </template>
            <template v-else-if="placementsRefused">
              <span class="summary-strong">{{ totalVendorCount }}</span>
              {{ totalVendorCount === 1 ? 'vendor' : 'vendors' }}
            </template>
            <template v-else-if="!assigned">
              <span class="summary-strong">{{ tableVendorCount }}</span>
              {{ tableVendorCount === 1 ? 'vendor' : 'vendors' }}
            </template>
            <template v-else>
              <span class="summary-strong">{{ assignedVendorCount }}</span>
              of
              <span class="summary-strong">{{ tableVendorCount }}</span>
              vendors assigned
            </template>
          </div>
        </div>
      </template>

      <div class="vendors-body">
        <p v-if="loadError" class="error-text">{{ loadError }}</p>
        <NothingAssigned v-if="market && !assigned" :market="market" testid="vendors-empty" />

        <div
          v-if="market?.discord?.guildId && (discordChecked || mayCheck)"
          class="vendors-discord"
          data-testid="vendors-discord"
        >
          <label v-if="discordChecked" class="vendors-discord-filter">
            <span class="field-label">Discord</span>
            <select
              class="field field--select"
              :value="discordShown ?? ''"
              name="vendors-discord-filter"
              data-testid="vendors-discord-filter"
              @change="showDiscord(($event.target as HTMLSelectElement).value)"
            >
              <option value="">All vendors</option>
              <option v-for="state in DISCORD_SHOWN" :key="state" :value="state">
                {{ discordShownLabel(state) }} ({{ discordCounts.get(state) }})
              </option>
            </select>
          </label>
          <div class="vendors-discord-actions" data-testid="vendors-discord-actions">
            <span
              v-if="discordChecked"
              class="vendors-discord-checked"
              data-testid="vendors-discord-checked"
            >
              {{ checkedWords }}
            </span>
            <button
              v-if="mayCheck"
              type="button"
              class="btn btn--secondary"
              :disabled="checking || runningRoles"
              data-testid="vendors-discord-check"
              @click="runCheck"
            >
              {{ checking ? 'Checking Discord…' : 'Check Discord' }}
            </button>
            <button
              v-if="mayGive"
              type="button"
              class="btn btn--secondary"
              :disabled="checking || runningRoles"
              data-testid="vendors-discord-give"
              @click="giving = true"
            >
              {{ runningRoles ? 'Giving roles…' : 'Give roles' }}
            </button>
          </div>
          <p v-if="checkError" class="error-text" role="alert" data-testid="vendors-discord-error">
            {{ checkError }}
          </p>
        </div>

        <DiscordRoleReport
          v-if="market?.discord?.guildId && roleRun"
          :run="roleRun"
          :addresses="addressesById"
          :names="vendorNames"
          :legal-names="legalNames"
          :now="now"
          :offered="offeredMatches"
        />

        <ResultFilterBar
          v-if="assigned && tableRows.length"
          class="vendors-filters"
          :offered="offered"
          :options="filterOptionsShown"
          testid="vendors"
        />

        <div v-if="isLoading" class="loading-state">
          <div class="spinner" aria-hidden="true" />
          <span>Loading vendors…</span>
        </div>

        <div v-else-if="filteredVendors.length === 0" class="empty-state empty-state--inline">
          <p v-if="totalVendorCount === 0">No vendors found.</p>
          <p v-else-if="filterText.trim()">No vendors match "{{ filterText }}".</p>
          <p v-else-if="placeFiltered">No vendors match these filters.</p>
          <p v-else-if="discordShown">
            No vendor reads “{{ discordShownLabel(discordShown) }}” in Discord.
          </p>
          <p v-else-if="onlyUnassigned">Every vendor has a table.</p>
          <p v-else-if="shown === 'rejected'">Nobody was rejected.</p>
        </div>

        <ListFrame
          v-if="filteredVendors.length"
          v-show="!isLoading"
          :items="filteredVendors"
          :filter-key="listFilterKey"
          :item-key="(vendor) => String(vendor.rowIndex)"
          :noun="{ one: 'vendor', many: 'vendors' }"
          testid="vendors-list"
        >
          <template #rows="{ rows }">
            <ul class="vendor-list">
              <li
                v-for="vendor in rows"
                :key="vendor.rowIndex"
                data-list-row
                tabindex="-1"
                class="vendor-row"
                :class="{ 'vendor-row--open': vendor.email === drawer.email.value }"
                :data-open="vendor.email === drawer.email.value ? '' : undefined"
              >
                <button
                  type="button"
                  class="vendor-row-button"
                  @click="drawer.open(vendor.email)"
                  data-testid="vendors-list-item"
                >
                  <VendorIdentity
                    class="vendor-email"
                    :email="vendor.displayEmail"
                    :names="vendorNames"
                  />
                  <span v-if="assigned || discordChecked" class="vendor-meta">
                    <span v-if="discordChecked" class="vendor-discord">
                      <span
                        v-if="discordByApplication.get(vendor.applicationId)"
                        :class="
                          discordShownChip(discordByApplication.get(vendor.applicationId)!.shown)
                        "
                        data-testid="vendors-list-discord"
                        ><span class="visually-hidden">Discord: </span
                        >{{
                          discordShownLabel(discordByApplication.get(vendor.applicationId)!.shown)
                        }}</span
                      >
                    </span>
                    <template v-if="assigned">
                      <span class="vendor-standing">
                        <span
                          v-if="vendor.needsATable"
                          class="vendor-badge"
                          :class="
                            vendor.isAssigned
                              ? 'vendor-badge--assigned'
                              : 'vendor-badge--unassigned'
                          "
                          data-testid="vendors-list-badge"
                        >
                          {{ vendor.isAssigned ? 'Assigned' : 'Unassigned' }}
                        </span>
                        <span
                          v-else
                          :class="statusChip(vendor.status)"
                          data-testid="vendors-list-status"
                          >{{ statusLabel(vendor.status) }}</span
                        >
                      </span>
                      <span v-if="anyAdded" class="vendor-added">
                        <span
                          v-if="vendor.added"
                          class="chip chip--informational"
                          data-testid="vendors-list-status"
                          >Added</span
                        >
                      </span>
                      <span
                        v-if="!placementsRefused"
                        class="vendor-date-count"
                        data-testid="vendor-date-count"
                      >
                        {{ vendor.assignedDateCount }} of {{ vendor.reachableDateCount }}
                        {{ vendor.reachableDateCount === 1 ? 'date' : 'dates' }}
                      </span>
                    </template>
                  </span>
                </button>
              </li>
            </ul>
          </template>
        </ListFrame>
      </div>
    </MarketFrame>

    <AddVendorDialog
      :open="adding"
      :market-id="marketId"
      :form="market?.applicationForm"
      :price-reads="market?.priceReads ?? []"
      @close="adding = false"
      @added="vendorAdded"
    />
    <GiveRolesDialog
      :open="giving"
      :market-id="marketId"
      :role-name="market?.discord?.roleName ?? ''"
      :server-name="market?.discord?.guildName ?? ''"
      :assigned="seatedCount"
      @close="giving = false"
      @giving="runningRoles = true"
      @given="rolesGiven"
      @refused="rolesRefused"
    />
    <ExportVendorsDialog
      :open="exporting"
      :market-id="marketId"
      :seed="exportSeed"
      @close="exporting = false"
    />
    <VendorDrawer
      :market="market"
      :details="details"
      :email="drawer.email.value"
      :tab="drawer.tab.value"
      @close="drawer.close()"
      @update:tab="drawer.setTab"
    />
  </div>
</template>

<style scoped>
.vendors-view {
  width: 100%;
}

.vendors-body {
  padding: var(--space-6);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  flex: 1;
  color: var(--mm-black);
}

.vendors-toolbar {
  background-color: var(--mm-white);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.vendors-shown {
  display: flex;
  gap: var(--space-2);
}

.filter-label {
  font-size: var(--text-sm);
  color: var(--mm-black);
  opacity: 0.75;
}

.filter-input {
  flex: 1 1 16rem;
  min-width: 0;
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.summary-line {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  white-space: nowrap;
}

.summary-strong {
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-green);
  margin: 0 var(--space-hairline);
}

.error-text {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.vendors-body > .error-text {
  text-wrap: balance;
}

.loading-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-12) 0;
  color: var(--mm-black);
  opacity: 0.75;
}

.spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 3px solid var(--mm-border);
  border-top-color: var(--mark);
  animation: spinner-spin 0.9s linear infinite;
}

@keyframes spinner-spin {
  to {
    transform: rotate(360deg);
  }
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  padding: var(--space-12) var(--space-4);
  text-align: center;
  color: var(--mm-text-muted);
}

.empty-state--inline {
  padding: var(--space-8) var(--space-4);
}

.vendor-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.vendor-row {
  margin: 0;
}

.vendor-row-button {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  cursor: pointer;
  text-align: left;
  color: var(--mm-black);
  box-shadow: var(--shadow-card);
  transition:
    border-color 0.15s ease-in-out,
    box-shadow 0.15s ease-in-out,
    transform 0.05s ease-in-out;
}

.vendor-row-button:hover {
  border-color: var(--mark);
  box-shadow: var(--shadow-card);
}

.vendor-row-button:active {
  transform: translateY(1px);
}

.vendor-row--open .vendor-row-button {
  --focus-border: var(--focus-border-on-fill);
  background: var(--on-fill);
  border-color: var(--mark);
}

.vendor-row--open .vendor-row-button:hover {
  background: var(--on-fill-hover);
}

.vendor-row--open .vendor-row-button:active {
  background: var(--on-fill-pressed);
}

.vendor-row--open :is(.chip, .vendor-badge) {
  background: var(--mm-white);
}

.vendor-row--open :deep(.vendor-identity-email),
.vendor-row--open .vendor-date-count {
  color: var(--mm-text-muted-on-beige);
}

.vendor-email {
  font-size: var(--text-sm);
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.vendor-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-shrink: 0;
}

.vendor-discord {
  display: inline-flex;
  justify-content: center;
  min-width: 104px;
}

.vendor-added {
  display: inline-flex;
  justify-content: center;
  min-width: 52px;
}

.vendors-discord {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-3);
}

.vendors-discord-filter {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.vendors-discord-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-3);
  margin-left: auto;
}

.vendors-discord-checked {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  line-height: var(--control-height);
}

.vendors-discord .error-text {
  flex-basis: 100%;
}

.vendor-standing {
  display: inline-flex;
  justify-content: center;
  min-width: 92px;
}

.vendor-badge {
  display: inline-flex;
  align-items: center;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-pill);
  font-family: var(--font-display);
  font-size: var(--text-xs);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.vendor-badge--assigned {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
}

.vendor-badge--unassigned {
  background: var(--mm-chip-attention);
  color: var(--mm-text-yellow-on-tint);
}

.vendor-date-count {
  font-variant-numeric: tabular-nums;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  white-space: nowrap;
  min-width: 14ch;
  text-align: end;
}

@media (max-width: 720px) {
  .vendor-row-button {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }

  .vendor-meta {
    width: 100%;
    flex-wrap: wrap;
    row-gap: var(--space-2);
  }

  .vendor-discord,
  .vendor-standing,
  .vendor-added {
    justify-content: flex-start;
  }

  .vendor-date-count {
    margin-left: auto;
  }

  .summary-line {
    white-space: normal;
  }
}

@media (width <= 640px) {
  .vendors-toolbar {
    padding-inline: var(--space-4);
  }

  .filter-input {
    flex-basis: 100%;
  }

  .vendors-discord-actions {
    margin-left: 0;
    flex-basis: 100%;
  }

  .vendors-discord-checked {
    flex-basis: 100%;
    line-height: normal;
  }

  .vendors-body {
    padding: var(--space-4);
  }
}
</style>
