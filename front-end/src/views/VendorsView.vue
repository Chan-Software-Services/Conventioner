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

/**
 * Nobody is signed in: the page says so and reads nothing. Asked again on each market, as the page
 * reads each, and by Try again.
 */
const signedOut = ref(!signedInEmail());
watch(marketId, () => (signedOut.value = !signedInEmail()), { flush: 'sync' });

/**
 * The market's vendors, read on arriving at each market and shared with the drawer (E35/F01/S01):
 * one keyed read, so a move to another market never shows the last one's vendors (T421).
 */
const details = useVendorDetails(
  computed(() => (signedOut.value ? '' : marketId.value)),
  market,
  { lazy: false },
);
const { tableRows, vendorNames, legalNames, isLoading } = details;
/** The open vendor and tab, in the address. */
const drawer = useVendorDrawer();

/**
 * Why the vendors are not as the server has them. Hidden while a read is out, as the drawer hides
 * its own, so a failed re-read is never said over "Loading vendors…" in place of the rows it kept.
 */
const loadError = computed(() => {
  if (signedOut.value) return 'You must be signed in.';
  return isLoading.value ? '' : details.loadError.value;
});

/** The frame's Try again: a sign-in found since reads the market, else the vendors are read again. */
function readAgain(): void {
  const wasSignedOut = signedOut.value;
  signedOut.value = !signedInEmail();
  if (signedOut.value === wasSignedOut) void details.load();
}

/**
 * Every applicant (E36/F02/S04): anyone may be seated by hand, so anyone may need finding. The
 * counts are of the vendors who need a table - the run's own and those added by hand (E38/F08/S02)
 * - as the Assignments page's are, because a rejected applicant counted as an unassigned vendor
 * made this page disagree with it (bug 10).
 */
const vendors = computed(() => details.rows.value);
/**
 * When the server cannot say where vendors sit (T123): the applications are listed, and nothing on
 * the page says who is placed or not - no date count, no "Unassigned only", no filter by where they
 * sit, no "N of M assigned".
 */
const placementsRefused = computed(() => details.loaded.value && !details.placementsRead.value);
const tableVendors = computed(() => vendors.value.filter((v) => v.needsATable));
const isRejected = (v: { reviewState: ReviewState }) => v.reviewState === 'rejected';
const anyRejected = computed(() => vendors.value.some(isRejected));

/**
 * One kind of applicant, in the address so a link is a link: "Unassigned only", where "N
 * unassigned" on the Assignments page leads (E22/F04/S04), and "Rejected only" beside it.
 */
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

/**
 * The Assignments page's filters, asked of where each vendor is placed (E28/F02/S02): the same bar and
 * the same address keys as the tables, so a filter set there is still set here.
 */
const { filters: addressFilters, setFilter } = useResultFilters();
/**
 * The search, as typed, in the address, so a refresh and a link keep it. Under the Assignments page's
 * key, but it never travels between them (`placeFilterQuery`), and the bar here neither offers nor
 * clears it.
 */
const filterText = computed(() => addressFilters.value.search);
/** The where-filters, or the date alone beside "Unassigned only" (`filtersBeside`). */
const offered = computed(() =>
  // None on a refused read: a filter by where vendors sit would ask that read of the list, and
  // Export opens on these.
  placementsRefused.value ? [] : filtersBeside('vendors', onlyUnassigned.value),
);
const filters = computed(() => offeredFilters(addressFilters.value, offered.value));
const filterOptionsShown = computed(() => filterOptions(tableRows.value));
const placeFiltered = computed(() => hasPlaceFilter(filters.value));

/**
 * Who is in the market's Discord server (E46/F01/S03), as the last "Check Discord" found each
 * vendor: a column and a filter once a check has run, the filter in the address as `discord`. A
 * vendor offered a possible match, and one whose username was updated since, show as that
 * (E46/F01/S05), so the filter finds who needs an answer.
 */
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

/** "Check Discord" is the table's Connect Discord and give roles row (Q19: "admins only"). */
const mayCheck = computed(() => mayCheckDiscord(market.value));
const checking = ref(false);
const checkError = ref('');
async function runCheck(): Promise<void> {
  checking.value = true;
  checkError.value = '';
  try {
    await checkDiscord(marketId.value);
    // The states are the market's, so the market is read again (one market, from the server).
    await useMarketStore().refresh();
  } catch (err) {
    checkError.value = getApiErrorMessage(err, 'Discord could not be checked. Try again.');
    // A refusal may mean the card changed meanwhile, so the page reads what it is now.
    void useMarketStore().refresh();
  } finally {
    checking.value = false;
  }
}

/**
 * "Give roles" (E46/F01/S04), the same row: confirmed by the role's name and how many hold a seat
 * on any date, offered once anyone does. Its last run's report is the market's, read by everyone.
 */
const mayGive = computed(() => assigned.value && mayGiveRoles(market.value));
const giving = ref(false);
/**
 * While a run asks Discord, and while a check does, the other is not offered: a check that read
 * the members before a run's grants would be refused by the server anyway.
 */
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
  // The report and the states are the market's, so the market is read again.
  void useMarketStore().refresh();
}
function rolesRefused(): void {
  runningRoles.value = false;
  // A refusal may mean the card changed meanwhile, so the page reads what it is now.
  void useMarketStore().refresh();
}

/** "Checked 5 minutes ago" ages as the page sits, a turn of the minute within seconds of it. */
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

/** Whether the rows hold a slot for "Added": only while someone listed was added by hand. */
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
  // Name AND address. The box used to read "Filter by email" and match only that, which on a
  // market of 232 vendors meant knowing someone's address to find them by name.
  return listed.filter((v) => vendorMatches(term, v.email, vendorNames.value, legalNames.value));
});

/** Everything that narrows the rows: a change of any goes back to the first page (`ListFrame`). */
const listFilterKey = computed(() =>
  JSON.stringify([shown.value, filters.value, discordShown.value, filterText.value.trim()]),
);

/** A vendor who never applied, added by hand (E36/F03/S01): offered when the server would take it. */
const adding = ref(false);
const canAdd = computed(
  () => mayTake(market.value, MarketAction.AddVendor) && !market.value?.addingVendorsReason,
);
async function vendorAdded(email: string): Promise<void> {
  adding.value = false;
  // A write is followed by a re-read: the market's own facts count them too (publishOutcomes).
  void useMarketStore().refresh();
  await details.load();
  drawer.open(email);
}

/**
 * The vendors shown, as a CSV (E42/F01/S01): the dialog opens on this page's filters and search,
 * taken as it opens, so the file holds who the organizer was looking at.
 */
const exporting = ref(false);
/** Export is the table's Export CSV row (E39/F01/S02): a market that raises it hides the button. */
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
      <!-- The search stays in view with the frame; it used to stick inside the card's own
           scroller, which is gone (E21/F04/S02). -->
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
          <!-- With anything narrowing the list, it counts what is left (E28/F02/S02). -->
          <div class="summary-line" data-testid="vendors-summary">
            <template v-if="placeFiltered || shown || discordShown || filterText.trim()">
              <span class="summary-strong">{{ filteredVendors.length }}</span>
              of
              <span class="summary-strong">{{ totalVendorCount }}</span>
              vendors shown
            </template>
            <!-- Where they sit was refused, so nobody is counted as placed or not (T123). -->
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

        <!-- Who is in the Discord server (E46/F01/S03): the filter once a check has run, when it
             ran, and the check and "Give roles" (S04) for whoever the row allows. -->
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
          <!-- At the row's far right, with the filter or without it; on a phone under the filter. -->
          <div class="vendors-discord-actions" data-testid="vendors-discord-actions">
            <span
              v-if="discordChecked"
              class="vendors-discord-checked"
              data-testid="vendors-discord-checked"
            >
              {{ checkedWords }}
            </span>
            <!-- Standard buttons, the select's height, so on a desk they stand level with it. -->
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

        <!-- Hidden through a re-read rather than gone, so the rows shown stay as many. -->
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
                    <!-- Discord leads at every width, then the badge or verdict, then "Added", then the
                         date count, each a column of its own width, so every column holds one place down
                         the list. A vendor who applied after the check has no state yet, and keeps the
                         column empty. -->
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
                      <!-- Whoever needs a table says whether they have one, a vendor added by hand
                         included (E38/F08/S02); for anyone else the verdict stands there
                         (E36/F02/S04). -->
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
                      <!-- A slot of its own while anyone listed was added, held empty on everyone else,
                           so it never moves the columns before it (T137 review note 6). -->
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
  /* The frame places itself on the page (E26/F10/S01); this holds it and the vendor detail. */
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
  /* The label, the search, the show-only choices, the count, and adding a vendor: a row that
     wraps, since which of them are there depends on the market and the person. */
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

/* Muted by its ink, not by opacity: 0.8 over the whole line took the green counts to 3.2:1. */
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

/* Why the vendors are not as the server has them: two even lines on a phone, never one word alone. */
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
  border-top-color: var(--mm-green);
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
  /* No max-height and no overflow of its own: .vendors-body is the one scroller on this page.
     Two nested scrollers meant the wheel did different things depending on where the pointer
     was - the page scrolled 945/900 while the list scrolled 14,374/540. */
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
  border-color: var(--mm-green);
  box-shadow: var(--shadow-card);
}

.vendor-row-button:active {
  transform: translateY(1px);
}

/* The vendor whose details are open is the selected row: the on toggle's green tint inside a green
   border (`docs/design-system.md`), where it once drew a 2px black outline. */
.vendor-row--open .vendor-row-button {
  --focus-border: var(--focus-border-on-fill);
  background: var(--mm-chip-positive);
  border-color: var(--mm-green);
}

/* The tint is a chip's own ground, so a chip on it would lose its edge: each keeps its ink on
   white, where every chip ink measures higher than on its own tint. */
.vendor-row--open :is(.chip, .vendor-badge) {
  background: var(--mm-white);
}

/* `--mm-text-muted` is 4.27 on the tint; this is 5.25 (`contrast.test.ts`). Both muted lines take
   it: the address under a name, and the date count. */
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

/* The Discord state's column, as wide as "Possible match", its longest word, so the badge after
   it holds one column down the list. */
.vendor-discord {
  display: inline-flex;
  justify-content: center;
  min-width: 104px;
}

/* "Added"'s column, as wide as its chip, so the date count after it holds one column too. */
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

/* Laid out as the filter bar's pickers below it: the label on the select, as wide as its options. */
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
  /* On the select's line, not its label's. */
  line-height: var(--control-height);
}

.vendors-discord .error-text {
  flex-basis: 100%;
}

/* One column for the badge or the verdict, whatever its word, right before the date count. As wide
   as "Unassigned", the longest; centred, so "Assigned" sits in the middle of the same slot. */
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

/* A badge is a chip's ground and ink in its own type: the opaque `--mm-chip-*` ground, which reads
   the same whatever it sits on, and the ink `contrast.test.ts` holds to it. */
.vendor-badge--assigned {
  background: var(--mm-chip-positive);
  color: var(--mm-text-green); /* 5.34 on that ground */
}

.vendor-badge--unassigned {
  background: var(--mm-chip-attention); /* rgba(228, 166, 41, 0.30) over white */
  /* `--mm-text-yellow` measures 3.62 on this ground, 3.96 on the paler one it had: the Vendors page
     sweep never had an unassigned vendor on screen until one added by hand counted as one. */
  color: var(--mm-text-yellow-on-tint);
}

.vendor-date-count {
  /* Figures in a column need fixed-width digits (E15/F01/S03). Outfit's 0, 1 and 2 are different
     widths, so a right-aligned group shifts by a pixel or two per row and the column reads ragged
     down the list. */
  font-variant-numeric: tabular-nums;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  white-space: nowrap;
  /* "1 of 1 date" and "2 of 2 dates" differ by a letter: a fixed width, right-aligned, keeps the
     column's left edge straight down the list. 14ch holds "10 of 10 dates". */
  min-width: 14ch;
  text-align: end;
}

@media (max-width: 720px) {
  .vendor-row-button {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }

  /* Under the name, the columns keep their order and widths, starting at the name's edge, and the
     date count holds the right. The Discord state, the badge, "Added" and the date count are wider
     together than a phone's row, so they wrap there (T180). */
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

/*
 * A phone (T180): a vendor is looked up at the door, so the page fits the phone it is read on
 * (`meta.fitsAPhone`). The gutter is the door's, and the search takes a row of its own, the
 * filters, Export and Add a vendor wrapping beneath it.
 */
@media (width <= 640px) {
  .vendors-toolbar {
    padding-inline: var(--space-4);
  }

  .filter-input {
    flex-basis: 100%;
  }

  /* Under the filter, at the line's start, as the page's other wrapped controls are. */
  .vendors-discord-actions {
    margin-left: 0;
    flex-basis: 100%;
  }

  /* Over the two buttons, or "Give roles" falls alone onto a line of its own at 390. The control's
     line box was there to sit level with the select beside it, which is a line above here. */
  .vendors-discord-checked {
    flex-basis: 100%;
    line-height: normal;
  }

  .vendors-body {
    padding: var(--space-4);
  }
}
</style>
