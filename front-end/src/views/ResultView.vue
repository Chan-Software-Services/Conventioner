<script setup lang="ts">
import { MarketAction, mayTake } from '@/utils/marketActions';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import {
  api,
  getApiErrorMessage,
  getApiErrorStatus,
  isMarketChanged,
  isVendorHere,
} from '@/utils/api';
import { getFormattedDate } from '@/utils/utils';
import { signedInEmail } from '@/utils/signedIn';
import { vendorName, type VendorNames } from '@/utils/vendorIdentity';
import { formatPrice } from '@/utils/pricing';
import { loadAccount } from '@/utils/payments';
import PlacementDialog from '@/components/PlacementDialog.vue';
import ResultSeat from '@/components/ResultSeat.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import MarketFrame from '@/components/MarketFrame.vue';
import { useOpenMarket } from '@/utils/openMarket';
import { hasAssignment, resultsAreOut, settledBy } from '@/utils/marketPage';
import ResultSummary from '@/components/ResultSummary.vue';
import ResultFilterBar from '@/components/ResultFilterBar.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import RowGroup from '@/components/RowGroup.vue';
import { useGroupFolds } from '@/utils/useGroupFolds';
import { useResultFilters } from '@/utils/useResultFilters';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { useServerRead } from '@/utils/useServerRead';
import {
  HALF_TABLE_LEFT,
  HALF_TABLE_RIGHT,
  emptySeatsOn,
  seatHeldBy,
  seatedOn,
  type EmptySeat,
  type PlaceableVendor,
  type Seat,
  type SeatedVendor,
} from '@/utils/placementChange';
import {
  TABLE_STATUSES,
  filterOptions,
  filtersBeside,
  rowStatus,
  sectionsOnTheGrid,
  statusCounts as countStatuses,
  tablesMatching,
  type GridSection,
  type MarketTableRow,
  type TableStatus,
  type VendorSearch,
} from '@/utils/resultFilters';

interface DateGroup {
  date: string;
  displayDate: string;
  sections: GridSection[];
  rowCount: number;
}

const route = useRoute();

const marketId = computed(() => String(route.params.marketId ?? ''));
const { market, refresh: refreshMarket } = useOpenMarket(marketId);

const details = useVendorDetails(marketId, market);
const drawer = useVendorDrawer();

const orphanedSeats = computed(
  () => new Set((market.value?.orphanedPins ?? []).map((pin) => `${pin.date}|${pin.tableCode}`)),
);

const tablesShown = computed(() => {
  const shown = market.value;
  if (!shown) return false;
  if (hasAssignment(shown) || !shown.assignRefusalReason) return true;
  return settledBy(shown) !== null && mayTake(shown, MarketAction.Assign);
});

interface TablesRead {
  rows: MarketTableRow[];
  vendorNames: VendorNames;
  vendorSearch: VendorSearch;
  vendors: PlaceableVendor[];
}

async function readTables(id: string): Promise<TablesRead> {
  const resp = await api.get<Partial<TablesRead>>(`/markets/${encodeURIComponent(id)}/tables`);
  return {
    rows: Array.isArray(resp.data?.rows) ? resp.data.rows : [],
    vendorNames: resp.data?.vendorNames ?? {},
    vendorSearch: resp.data?.vendorSearch ?? {},
    vendors: Array.isArray(resp.data?.vendors) ? resp.data.vendors : [],
  };
}

const signInAsked = ref(0);

const tablesRead = useServerRead(
  () => {
    void signInAsked.value;
    return marketId.value && signedInEmail() ? marketId.value : null;
  },
  readTables,
  {
    failure: 'The tables could not be loaded.',
    refreshFailure: 'Could not update. The tables are as they were last read.',
  },
);

const allRows = computed(() => tablesRead.data.value?.rows ?? []);
const vendorNames = computed(() => tablesRead.data.value?.vendorNames ?? {});
const vendorSearch = computed(() => tablesRead.data.value?.vendorSearch ?? {});
const vendors = computed(() => tablesRead.data.value?.vendors ?? []);
const notApprovedAddresses = computed(
  () => new Set(vendors.value.filter((v) => v.notApproved).map((v) => v.email.toLowerCase())),
);
function notApproved(email: string | null | undefined): boolean {
  return Boolean(email) && notApprovedAddresses.value.has(String(email).toLowerCase());
}
const isLoading = computed(
  () => tablesRead.phase.value === 'loading' || tablesRead.phase.value === 'refreshing',
);
const errorMessage = computed(() => {
  if (!marketId.value) return 'Missing market id.';
  if (tablesRead.key.value === null) return 'You must be signed in to view tables.';
  const phase = tablesRead.phase.value;
  return phase === 'failed' || phase === 'refresh_failed' ? tablesRead.sentence.value : '';
});

function readTheTablesAgain(): void {
  const before = tablesRead.key.value;
  signInAsked.value += 1;
  if (tablesRead.key.value === before) void tablesRead.reread();
}

const { filters, setFilter } = useResultFilters();
const OFFERED = filtersBeside('tables');
const statusFilter = computed(() => filters.value.status);

function formatDisplayDate(date: string): string {
  return getFormattedDate(date) ?? date;
}

const filteredRows = computed(() =>
  tablesMatching(allRows.value, filters.value, vendorSearch.value),
);

const groupedRows = computed((): DateGroup[] => {
  const byDate = new Map<string, MarketTableRow[]>();
  for (const row of filteredRows.value) {
    const rows = byDate.get(row.date);
    if (rows) rows.push(row);
    else byDate.set(row.date, [row]);
  }

  const dateGroups: DateGroup[] = [];
  for (const [date, rows] of byDate.entries()) {
    const sections = sectionsOnTheGrid(rows, market.value?.setupObject);
    const rowCount = sections.reduce((sum, s) => sum + s.rows.length, 0);
    dateGroups.push({
      date,
      displayDate: formatDisplayDate(date),
      sections,
      rowCount,
    });
  }
  dateGroups.sort((a, b) => a.date.localeCompare(b.date));
  return dateGroups;
});

const SECTION_FOLD = 20;

const sectionKey = (date: string, section: string) => `${date}|${section}`;

const {
  allUnfolded: allSectionsUnfolded,
  isUnfolded: isSectionUnfolded,
  offered: aSectionFolds,
  reset: forgetSectionFolds,
  rows: tablesOnThePage,
  setUnfolded: setSectionUnfolded,
  toggleAll: toggleAllSections,
} = useGroupFolds(
  () =>
    groupedRows.value.flatMap(({ date, sections }) =>
      sections.map(({ section, rows }) => ({
        key: sectionKey(date, section),
        rows: rows.length,
      })),
    ),
  SECTION_FOLD,
);

const statusCounts = computed(() =>
  countStatuses(allRows.value, filters.value, vendorSearch.value),
);

const countPills = computed(() =>
  TABLE_STATUSES.map((kind) => {
    const count = statusCounts.value[kind];
    return { kind, count, fill: count === 0 ? 'count-badge--none' : `count-badge--${kind}` };
  }),
);

function toggleStatus(kind: TableStatus): void {
  setFilter('status', statusFilter.value === kind ? '' : kind);
}

const filterOptionsShown = computed(() => filterOptions(allRows.value));

watch(tablesRead.key, forgetSectionFolds);

interface OpenSeat {
  mode: 'place' | 'occupied';
  row: MarketTableRow;
  seat: Seat | null;
  occupantEmail: string | null;
}

const openSeat = ref<OpenSeat | null>(null);
const PLACEMENT_FAILED = 'That change could not be saved.';
const placement = useDialogSubmit({ opening: () => openSeat.value, failure: PLACEMENT_FAILED });

type HereChange = 'free' | 'move' | 'swap';

const hereQuestion = ref<{ sentence: string; change: HereChange; send: () => void } | null>(null);
const hereAsked = computed(() => {
  const asked = hereQuestion.value;
  return asked ? { sentence: asked.sentence, change: asked.change } : null;
});

function openPlace(row: MarketTableRow, seat: Seat | null): void {
  if (isLoading.value) return;
  hereQuestion.value = null;
  openSeat.value = { mode: 'place', row, seat, occupantEmail: null };
}

function openOccupied(row: MarketTableRow, email: string): void {
  if (isLoading.value) return;
  hereQuestion.value = null;
  openSeat.value = { mode: 'occupied', row, seat: seatHeldBy(row, email), occupantEmail: email };
}

function openHalf(row: MarketTableRow, email: string | null, side: Seat): void {
  if (email) openOccupied(row, email);
  else openPlace(row, side);
}

const readOnly = computed(() => !mayTake(market.value, MarketAction.Assign));

function closePlacement(): void {
  openSeat.value = null;
  hereQuestion.value = null;
}

function viewOccupant(): void {
  const email = openSeat.value?.occupantEmail;
  closePlacement();
  if (email) drawer.open(email);
}

const datesHeld = computed((): Record<string, string[]> => {
  const held: Record<string, Set<string>> = {};
  for (const row of allRows.value) {
    for (const email of row.assignmentSlots ?? []) {
      if (email) (held[email.toLowerCase()] ??= new Set()).add(row.date);
    }
  }
  return Object.fromEntries(Object.entries(held).map(([email, dates]) => [email, [...dates]]));
});

const marketCeiling = computed(
  () => market.value?.setupObject?.assignmentOptions?.maxAssignmentsPerVendor ?? null,
);

const seated = computed((): SeatedVendor[] => {
  const seat = openSeat.value;
  if (!seat) return [];
  return seatedOn(allRows.value, seat.row.date, market.value?.setupObject);
});
const emptySeats = computed((): EmptySeat[] => {
  const seat = openSeat.value;
  if (seat?.mode !== 'occupied') return [];
  return emptySeatsOn(allRows.value, seat.row.date, market.value?.setupObject, seat.row.tableCode);
});

function rereadTheTables(): Promise<unknown> {
  return Promise.all([
    tablesRead.reread(),
    details.loaded.value ? details.load() : Promise.resolve(),
  ]);
}

function runPlacementChange(
  change: HereChange,
  send: (whileHere: boolean) => Promise<unknown>,
  whileHere = false,
): void {
  const askedFirst = (err: unknown) => isVendorHere(err) && !whileHere;
  void placement.submit(
    async () => {
      hereQuestion.value = null;
      try {
        await send(whileHere);
      } catch (err: unknown) {
        if (!askedFirst(err) && getApiErrorStatus(err) === 409) {
          await Promise.all([rereadTheTables(), isMarketChanged(err) ? null : refreshMarket()]);
        }
        throw err;
      }
    },
    {
      done: async () => {
        closePlacement();
        await rereadAfterAChange();
      },
      refused: (err) => {
        if (!askedFirst(err)) return;
        hereQuestion.value = {
          sentence: getApiErrorMessage(err, PLACEMENT_FAILED),
          change,
          send: () => runPlacementChange(change, send, true),
        };
        return '';
      },
      late: (answer) => {
        if (answer.ok) void rereadAfterAChange();
      },
    },
  );
}

function rereadAfterAChange(): Promise<unknown> {
  return Promise.all([rereadTheTables(), refreshMarket()]);
}

function placementsUrl(): string {
  return `/markets/${encodeURIComponent(marketId.value)}/placements`;
}

function withWhileHere<T extends object>(body: T, whileHere: boolean): T {
  return whileHere ? { ...body, whileHere } : body;
}

function putPlacement(email: string, tableCode: string, tableChoice: Seat): void {
  const seat = openSeat.value;
  if (!seat) return;
  const body = { email, date: seat.row.date, tableCode, tableChoice };
  runPlacementChange('move', (whileHere) =>
    api.put(placementsUrl(), withWhileHere(body, whileHere)),
  );
}

function placeVendor(payload: { email: string; seat: Seat }): void {
  const seat = openSeat.value;
  if (seat) putPlacement(payload.email, seat.row.tableCode, payload.seat);
}

function moveOccupant(payload: { tableCode: string; seat: Seat }): void {
  const email = openSeat.value?.occupantEmail;
  if (email) putPlacement(email, payload.tableCode, payload.seat);
}

const seatOwed = ref<{ seat: OpenSeat; cents: number | null; currency: string | null } | null>(
  null,
);
watch(openSeat, async (seat) => {
  seatOwed.value = null;
  const email = seat?.occupantEmail;
  if (seat?.mode !== 'occupied' || !email || !mayTake(market.value, MarketAction.ChangeOwed)) {
    return;
  }
  try {
    const account = await loadAccount(marketId.value, email);
    if (openSeat.value !== seat) return;
    const line = account.lines.find((candidate) => candidate.date === seat.row.date);
    seatOwed.value = { seat, cents: line?.owedCents ?? null, currency: account.currency };
  } catch {}
});

const deduction = computed(() => {
  const owed = seatOwed.value;
  const email = owed?.seat.occupantEmail;
  if (!owed || owed.seat !== openSeat.value || !email || !owed.cents) return null;
  return {
    amount: formatPrice(owed.cents, owed.currency ?? 'CAD'),
    name: vendorName(email, vendorNames.value) || email,
  };
});

function freeSeat(deductOwed: boolean): void {
  const seat = openSeat.value;
  if (!seat?.occupantEmail) return;
  const data = {
    email: seat.occupantEmail,
    date: seat.row.date,
    ...(deductOwed && { deductOwed }),
  };
  runPlacementChange('free', (whileHere) =>
    api.delete(placementsUrl(), { data: withWhileHere(data, whileHere) }),
  );
}

function swapSeats(withEmail: string): void {
  const seat = openSeat.value;
  if (!seat?.occupantEmail) return;
  const body = { date: seat.row.date, emails: [seat.occupantEmail, withEmail] };
  runPlacementChange('swap', (whileHere) =>
    api.post(`${placementsUrl()}/swap`, withWhileHere(body, whileHere)),
  );
}
</script>

<template>
  <div class="tables-view">
    <MarketFrame :market="market" @retry="readTheTablesAgain">
      <div class="tables-body">
        <ResultSummary v-if="market" :market="market" />
        <ReadFailed
          v-if="errorMessage"
          name="tables"
          :message="errorMessage"
          @retry="readTheTablesAgain"
        />

        <template v-if="tablesShown">
          <div v-if="isLoading && !allRows.length" class="status-message">Loading tables…</div>

          <template v-else-if="allRows.length === 0 && !errorMessage">
            <div class="empty-state">
              <p>No tables found for this market.</p>
            </div>
          </template>

          <template v-else-if="allRows.length > 0">
            <ResultFilterBar
              class="filter-band"
              :offered="OFFERED"
              :options="filterOptionsShown"
              testid="tables"
            >
              <div class="counts-row">
                <span class="counts-primary" data-testid="tables-counts-primary">
                  {{ filteredRows.length }} of {{ allRows.length }} tables
                </span>
                <button
                  v-for="pill in countPills"
                  :key="pill.kind"
                  type="button"
                  class="count-badge"
                  :class="pill.fill"
                  :aria-pressed="statusFilter === pill.kind"
                  :disabled="pill.count === 0 && statusFilter !== pill.kind"
                  :title="pill.count === 0 ? undefined : `Show only ${pill.kind} tables`"
                  :aria-label="pill.count === 0 ? `0 ${pill.kind}, none to show` : undefined"
                  :data-testid="`tables-count-${pill.kind}`"
                  @click="toggleStatus(pill.kind)"
                >
                  <span
                    v-if="statusFilter === pill.kind"
                    class="count-badge-tick"
                    aria-hidden="true"
                    >✓</span
                  >{{ pill.count }} {{ pill.kind }}
                </button>
              </div>
            </ResultFilterBar>

            <div v-if="filteredRows.length === 0" class="empty-state">
              <p>No tables match the current filters.</p>
            </div>

            <div v-else class="date-groups">
              <button
                v-if="aSectionFolds"
                type="button"
                class="btn btn--secondary page-fold"
                data-testid="tables-show-all"
                @click="toggleAllSections"
              >
                {{ allSectionsUnfolded ? 'Show fewer' : `Show all ${tablesOnThePage} tables` }}
              </button>

              <section
                v-for="dateGroup in groupedRows"
                :key="dateGroup.date"
                class="date-group"
                :data-date="dateGroup.date"
                data-testid="tables-date-group"
              >
                <h2 class="date-heading" data-testid="tables-date-heading">
                  <span>{{ dateGroup.displayDate }}</span>
                  <span class="date-heading-count"
                    >{{ dateGroup.rowCount }}
                    {{ dateGroup.rowCount === 1 ? 'table' : 'tables' }}</span
                  >
                </h2>

                <RowGroup
                  v-for="sectionGroup in dateGroup.sections"
                  :key="`${dateGroup.date}-${sectionGroup.section}`"
                  class="section-group"
                  :heading="sectionGroup.section"
                  :items="sectionGroup.rows"
                  :itemKey="(row: MarketTableRow) => `${row.date}-${row.tableCode}`"
                  :level="3"
                  :fold="SECTION_FOLD"
                  :testid="`tables-section-${dateGroup.date}-${sectionGroup.section}`"
                  :unfolded="isSectionUnfolded(sectionKey(dateGroup.date, sectionGroup.section))"
                  @update:unfolded="
                    setSectionUnfolded(sectionKey(dateGroup.date, sectionGroup.section), $event)
                  "
                >
                  <template #heading>
                    <span class="section-heading">
                      <span class="section-heading-name">{{ sectionGroup.section }}</span>
                      <span
                        v-if="sectionGroup.location"
                        class="section-heading-meta"
                        data-testid="tables-section-heading-meta"
                        >{{ sectionGroup.location }}</span
                      >
                      <span
                        v-if="sectionGroup.tier"
                        class="section-heading-meta"
                        data-testid="tables-section-heading-meta"
                        >{{ sectionGroup.tier }}</span
                      >
                    </span>
                  </template>
                  <template #row="{ item: row }">
                    <div
                      class="table-row"
                      :class="{
                        'table-row--empty': rowStatus(row).label === 'empty',
                        'table-row--partial': rowStatus(row).label === 'partial',
                      }"
                      :data-table-code="row.tableCode"
                      :data-status="rowStatus(row).label"
                      data-testid="tables-table-row"
                    >
                      <div class="table-row-head">
                        <span class="table-code">{{ row.tableCode }}</span>
                        <span
                          v-if="rowStatus(row).label !== 'empty'"
                          class="chip"
                          :class="
                            row.tableChoice.toLowerCase().includes('full')
                              ? 'chip--positive'
                              : 'chip--neutral'
                          "
                          data-testid="tables-table-choice"
                        >
                          {{ row.tableChoice }}
                        </span>
                        <span v-if="row.tier" class="meta-tag">{{ row.tier }}</span>
                        <span v-if="row.location" class="meta-tag">{{ row.location }}</span>
                        <span
                          v-if="orphanedSeats.has(`${row.date}|${row.tableCode}`)"
                          class="chip chip--attention"
                          data-testid="tables-orphaned"
                          >No longer in the plan - move or free this vendor</span
                        >
                      </div>

                      <div class="table-row-assignment">
                        <ResultSeat
                          v-if="rowStatus(row).label === 'empty'"
                          :email="null"
                          vacantLabel="Unassigned"
                          :names="vendorNames"
                          :readOnly="readOnly"
                          @open="openPlace(row, null)"
                        />
                        <ResultSeat
                          v-else-if="rowStatus(row).isFull"
                          :email="rowStatus(row).leftEmail"
                          :notApproved="notApproved(rowStatus(row).leftEmail)"
                          vacantLabel="Unassigned"
                          whole
                          :names="vendorNames"
                          :readOnly="readOnly"
                          @open="openOccupied(row, rowStatus(row).leftEmail!)"
                          @view="drawer.open(rowStatus(row).leftEmail!)"
                        />
                        <template v-else>
                          <div class="half-slot">
                            <span class="half-slot-label">Left</span>
                            <ResultSeat
                              :email="rowStatus(row).leftEmail"
                              :notApproved="notApproved(rowStatus(row).leftEmail)"
                              vacantLabel="Vacant"
                              :names="vendorNames"
                              :readOnly="readOnly"
                              @open="openHalf(row, rowStatus(row).leftEmail, HALF_TABLE_LEFT)"
                              @view="drawer.open(rowStatus(row).leftEmail!)"
                            />
                          </div>
                          <div class="half-slot">
                            <span class="half-slot-label">Right</span>
                            <ResultSeat
                              :email="rowStatus(row).rightEmail"
                              :notApproved="notApproved(rowStatus(row).rightEmail)"
                              vacantLabel="Vacant"
                              :names="vendorNames"
                              :readOnly="readOnly"
                              @open="openHalf(row, rowStatus(row).rightEmail, HALF_TABLE_RIGHT)"
                              @view="drawer.open(rowStatus(row).rightEmail!)"
                            />
                          </div>
                        </template>
                      </div>
                    </div>
                  </template>
                </RowGroup>
              </section>
            </div>
          </template>
        </template>
      </div>
    </MarketFrame>

    <PlacementDialog
      v-if="openSeat"
      :open="true"
      :mode="openSeat.mode"
      :date="openSeat.row.date"
      :dateLabel="formatDisplayDate(openSeat.row.date)"
      :tableCode="openSeat.row.tableCode"
      :section="openSeat.row.section"
      :tier="openSeat.row.tier"
      :seat="openSeat.seat"
      :occupantEmail="openSeat.occupantEmail"
      :vendors="vendors"
      :datesHeld="datesHeld"
      :marketCeiling="marketCeiling"
      :seated="seated"
      :emptySeats="emptySeats"
      :vendorNames="vendorNames"
      :vendorSearch="vendorSearch"
      :submission="placement"
      :deduction="deduction"
      :question="hereAsked"
      :resultsOut="resultsAreOut(market?.allocation)"
      @place="placeVendor"
      @free="freeSeat"
      @swap="swapSeats"
      @move="moveOccupant"
      @anyway="hereQuestion?.send()"
      @view="viewOccupant"
      @close="closePlacement"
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
.tables-view {
  width: 100%;
}

.tables-body {
  padding: var(--space-6);
  color: var(--mm-black);
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.tables-body > .read-failed {
  margin: 0;
}

.tables-body > .read-failed :deep(p) {
  text-wrap: balance;
}

.filter-band {
  position: sticky;
  top: 0;
  z-index: 2;
  background-color: var(--mm-white);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--mm-border);
}

.counts-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.counts-primary {
  font-variant-numeric: tabular-nums;
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.count-badge {
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  padding: var(--space-hairline) var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-card);
  font-family: inherit;
  font-size: var(--text-xs);
  line-height: normal;
  cursor: pointer;
}

.count-badge[aria-pressed='true'] {
  font-weight: 600;
}

.count-badge-tick {
  margin-right: var(--space-1);
  font-weight: 600;
}

.count-badge:disabled {
  cursor: default;
}

.count-badge--assigned {
  --focus-border: var(--focus-border-on-fill);
  background-color: var(--mm-green);
  border-color: var(--mm-green);
  color: var(--mm-white);
}

.count-badge--partial {
  --focus-border: var(--focus-border-on-fill);
  background-color: var(--mm-yellow);
  border-color: var(--mm-yellow);
  color: var(--mm-black);
}

.count-badge--assigned:hover:not(:disabled) {
  background-color: var(--mm-green-hover);
  border-color: var(--mm-green-hover);
}

.count-badge--partial:hover:not(:disabled) {
  background-color: var(--mm-yellow-hover);
  border-color: var(--mm-yellow-hover);
}

.count-badge--empty:hover:not(:disabled),
.count-badge--none:hover:not(:disabled) {
  background-color: var(--mm-beige-hover);
}

.count-badge--empty,
.count-badge--none {
  background-color: var(--mm-beige);
  color: var(--mm-black);
  border-color: var(--mm-border);
}

.status-message {
  padding: var(--space-12) 0;
  text-align: center;
  color: var(--mm-text-muted);
}

.empty-state {
  padding: var(--space-12) 0;
  text-align: center;
  color: var(--mm-text-muted);
}

.date-groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
}

.date-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.date-heading {
  margin: 0;
  padding-bottom: var(--space-2);
  border-bottom: 2px solid var(--mm-black);
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.date-heading-count {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.page-fold {
  align-self: flex-start;
}

.section-group {
  padding-left: var(--space-1);
}

.section-heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.section-heading-name {
  font-size: var(--text-md);
}

.section-heading-meta {
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  padding: var(--space-hairline) var(--space-2);
  background-color: var(--mm-beige);
  border-radius: var(--radius-card);
  color: var(--mm-black);
}

.table-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  background-color: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.table-row--partial {
  background-color: var(--mm-tint-attention-light);
}

.table-row--empty {
  background-color: var(--mm-tint-attention);
}

.table-row-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.table-code {
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
  letter-spacing: 0.5px;
}

.meta-tag {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.table-row-assignment {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-top: var(--space-1);
  border-top: 1px dashed var(--mm-border);
}

.half-slot {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  min-width: 0;
  flex: 1;
}

.half-slot-label {
  font-family: var(--font-display);
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

@media (width <= 640px) {
  .tables-body {
    padding: var(--space-4);
  }

  .filter-band {
    position: static;
  }

  .count-badge {
    min-height: var(--target-min);
    padding-inline: var(--space-3);
    font-size: var(--text-sm);
  }

  .half-slot {
    flex-basis: 100%;
  }
}
</style>
