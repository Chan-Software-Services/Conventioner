<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';
import { useMediaQuery } from '@vueuse/core';
import { marketPath } from '@/utils/market';
import { hasAssignment } from '@/utils/marketPage';
import { useOpenMarket } from '@/utils/openMarket';
import { PAYMENT_WRITTEN, balanceChip, balanceText, money } from '@/utils/payments';
import {
  loadMarketPayments,
  owingCounted,
  paidOwingNothing,
  paymentsFilters,
  paymentsShownFrom,
  paymentsSortFrom,
  paymentsSortQuery,
  shownVendors,
  vendorShownIn,
  type MarketPayments,
  type PaymentsFigures,
  type PaymentsShown,
  type PaymentsSortKey,
} from '@/utils/paymentsPage';
import { withoutQueryKey } from '@/utils/routeQuery';
import { signedInEmail } from '@/utils/signedIn';
import { dateLabel, useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { useServerRead } from '@/utils/useServerRead';
import ListFrame from '@/components/ListFrame.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import NothingAssigned from '@/components/NothingAssigned.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import VendorIdentity from '@/components/VendorIdentity.vue';

const route = useRoute();
const router = useRouter();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

const signedIn = ref(!!signedInEmail());
watch(marketId, () => (signedIn.value = !!signedInEmail()), { flush: 'sync' });
const readId = computed(() => (signedIn.value ? marketId.value : ''));

const details = useVendorDetails(readId, market, { lazy: false });
const names = computed(() => details.vendorNames.value);
const drawer = useVendorDrawer();

const paymentsRead = useServerRead(() => readId.value || null, loadMarketPayments, {
  failure: 'The payments could not be loaded.',
});
provide(PAYMENT_WRITTEN, () => void paymentsRead.reread());
const found = computed<MarketPayments | null>(() => paymentsRead.data.value);
const loadError = computed(() =>
  paymentsRead.phase.value === 'failed' || paymentsRead.phase.value === 'refresh_failed'
    ? paymentsRead.sentence.value
    : '',
);

const listRead = computed(
  () =>
    paymentsRead.phase.value !== 'loading' &&
    paymentsRead.phase.value !== 'empty' &&
    (details.loaded.value || !!details.loadError.value),
);

function readAgain(): void {
  const wasSignedIn = signedIn.value;
  signedIn.value = !!signedInEmail();
  if (signedIn.value !== wasSignedIn) return;
  void paymentsRead.reread();
  void details.load();
}

const priced = computed(() => found.value?.currency != null);
const counted = computed(() => owingCounted(found.value));
const amount = (cents: number) => money(cents, { currency: found.value?.currency ?? null });

const FIGURES: readonly { key: keyof PaymentsFigures; label: string }[] = [
  { key: 'owedCents', label: 'Owed' },
  { key: 'paidCents', label: 'Paid' },
  { key: 'stillOwedCents', label: 'Still owed' },
  { key: 'paidMoreCents', label: 'Paid more than owed' },
];

const breakdowns = computed(() => {
  const read = found.value;
  if (!read) return [];
  return [
    {
      id: 'tier',
      title: 'By tier',
      head: 'Tier',
      rows: read.byTier.map((row) => ({ ...row, label: row.tier ?? 'No table' })),
    },
    {
      id: 'date',
      title: 'By date',
      head: 'Date',
      rows: read.byDate.map((row) => ({
        ...row,
        label: row.date ? dateLabel(row.date) : 'No table',
      })),
    },
  ];
});

const filters = computed(() => paymentsFilters(found.value));
const shown = computed(() => paymentsShownFrom(route.query.show, found.value));
const search = computed(() => String(route.query.search ?? ''));
const sort = computed(() => paymentsSortFrom(route.query));
const onPhone = useMediaQuery('(width <= 640px)');

function replaceQuery(query: LocationQuery): void {
  void router.replace({ query });
}

function show(choice: PaymentsShown): void {
  replaceQuery(
    shown.value === choice
      ? withoutQueryKey(route.query, 'show')
      : { ...route.query, show: choice },
  );
}

function setSearch(value: string): void {
  replaceQuery(value ? { ...route.query, search: value } : withoutQueryKey(route.query, 'search'));
}

function sortBy(key: PaymentsSortKey): void {
  const query = withoutQueryKey(withoutQueryKey(route.query, 'sort'), 'order');
  replaceQuery({ ...query, ...paymentsSortQuery(sort.value, key) });
}

const vendors = computed(() => found.value?.vendors ?? []);
const listed = computed(() =>
  shownVendors(
    vendors.value,
    {
      shown: shown.value,
      search: search.value,
      names: names.value,
      legalNames: details.legalNames.value,
    },
    sort.value,
  ),
);
const counts = computed(
  () =>
    new Map(
      filters.value.map((f) => [f.id, vendors.value.filter((v) => vendorShownIn(v, f.id)).length]),
    ),
);
const narrowed = computed(() => !!shown.value || !!search.value.trim());
const listFilterKey = computed(() =>
  JSON.stringify([shown.value, search.value.trim(), sort.value.key, sort.value.descending]),
);

const COLUMNS: readonly { key: PaymentsSortKey; label: string; amount: boolean }[] = [
  { key: 'vendor', label: 'Vendor', amount: false },
  { key: 'owed', label: 'Owed', amount: true },
  { key: 'paid', label: 'Paid', amount: true },
  { key: 'difference', label: 'Difference', amount: true },
];

function ariaSort(key: PaymentsSortKey): 'ascending' | 'descending' | undefined {
  if (sort.value.key !== key) return undefined;
  return sort.value.descending ? 'descending' : 'ascending';
}

const nobodyShown = computed(() => {
  const term = search.value.trim();
  if (term) return `No vendor matches "${term}".`;
  if (shown.value === 'owes') return 'Nobody owes anything.';
  if (shown.value === 'paid') return 'Nobody has paid in full yet.';
  return 'Nobody paid more than they owe.';
});
</script>

<template>
  <div class="payments-view">
    <MarketFrame :market="market" @retry="readAgain">
      <template #pinned>
        <div v-if="market && vendors.length" class="payments-toolbar">
          <label class="payments-search-label" for="payments-search">Search vendors</label>
          <input
            id="payments-search"
            :value="search"
            type="search"
            placeholder="Filter by name or email…"
            autocomplete="off"
            class="payments-search"
            data-testid="payments-search"
            @input="setSearch(($event.target as HTMLInputElement).value)"
          />
          <div
            v-if="filters.length"
            class="payments-shown"
            role="group"
            aria-label="Show only"
            data-testid="payments-shown"
          >
            <button
              v-for="filter in filters"
              :key="filter.id"
              type="button"
              class="btn btn--secondary btn--compact"
              :aria-pressed="shown === filter.id"
              :data-words="`${filter.label} (${counts.get(filter.id)}) ×`"
              :data-testid="`payments-show-${filter.id}`"
              @click="show(filter.id)"
            >
              {{ filter.label }} ({{ counts.get(filter.id) }})<span
                v-if="shown === filter.id"
                aria-hidden="true"
              >
                &times;</span
              >
            </button>
          </div>
          <div class="payments-summary" data-testid="payments-summary">
            <template v-if="narrowed">
              <span class="payments-summary-strong">{{ listed.length }}</span>
              of
              <span class="payments-summary-strong">{{ vendors.length }}</span>
              vendors shown
            </template>
            <template v-else>
              <span class="payments-summary-strong">{{ vendors.length }}</span>
              {{ vendors.length === 1 ? 'vendor' : 'vendors' }}
            </template>
          </div>
        </div>
      </template>

      <div class="payments-body">
        <p v-if="loadError" class="payments-error" role="alert">{{ loadError }}</p>
        <p v-else-if="!found" class="payments-note">Loading payments…</p>

        <template v-else-if="market">
          <p v-if="!priced" class="note" data-testid="payments-unpriced">
            {{
              counted
                ? 'Pricing is off for this market, so a vendor owes only an amount set by hand on their Payment tab, or a refund beyond what they paid.'
                : 'Pricing is off for this market, so nobody owes anything for a table.'
            }}
            <RouterLink :to="marketPath(market.id, 'setup')" data-testid="payments-pricing-link"
              >Set prices on Market Setup's Pricing card</RouterLink
            >.
          </p>
          <NothingAssigned
            v-if="!vendors.length && !hasAssignment(market)"
            :market="market"
            testid="payments-empty"
          />
          <p v-else-if="!vendors.length" class="payments-note" data-testid="payments-nobody">
            Nobody holds a table or has paid yet.
          </p>

          <template v-if="vendors.length && counted">
            <section class="payments-section" aria-labelledby="payments-totals-title">
              <h2 id="payments-totals-title" class="payments-title">The market's money</h2>
              <dl class="payments-figures" data-testid="payments-totals">
                <div
                  v-for="figure in FIGURES"
                  :key="figure.key"
                  class="payments-figure"
                  :data-testid="`payments-total-${figure.key}`"
                >
                  <dt>{{ figure.label }}</dt>
                  <dd>{{ amount(found.totals[figure.key]) }}</dd>
                </div>
              </dl>
              <div class="payments-breakdowns">
                <div
                  v-for="breakdown in breakdowns"
                  :key="breakdown.id"
                  class="payments-breakdown"
                  :data-testid="`payments-by-${breakdown.id}`"
                >
                  <h3 class="payments-subtitle">{{ breakdown.title }}</h3>
                  <table role="table" class="payments-table payments-table--figures">
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader" scope="col">{{ breakdown.head }}</th>
                        <th
                          v-for="figure in FIGURES"
                          :key="figure.key"
                          role="columnheader"
                          scope="col"
                        >
                          {{ figure.label }}
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      <tr
                        v-for="row in breakdown.rows"
                        :key="row.label"
                        role="row"
                        :data-testid="`payments-by-${breakdown.id}-row`"
                      >
                        <th role="rowheader" scope="row">{{ row.label }}</th>
                        <td
                          v-for="figure in FIGURES"
                          :key="figure.key"
                          role="cell"
                          :data-figure="figure.key"
                        >
                          <span class="payments-cell-label" aria-hidden="true">{{
                            figure.label
                          }}</span>
                          {{ amount(row[figure.key]) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <div class="payments-captions">
                <p class="payments-caption">
                  A payment is a vendor's, not a day's: what each vendor paid is shared across their
                  table-days by what each owes.
                </p>
                <p
                  v-if="paidOwingNothing(found)"
                  class="payments-caption"
                  data-testid="payments-unpriced-caption"
                >
                  "Paid" includes what vendors who owe nothing paid; only a vendor who owes can pay
                  more than owed.
                </p>
              </div>
            </section>
          </template>

          <section
            v-if="vendors.length"
            class="payments-section"
            aria-labelledby="payments-vendors-title"
          >
            <h2
              id="payments-vendors-title"
              class="payments-title"
              data-testid="payments-vendors-title"
            >
              Vendors
            </h2>
            <p v-if="!listRead" class="payments-note" data-testid="payments-vendors-loading">
              Loading vendors…
            </p>
            <p v-else-if="!listed.length" class="payments-note" data-testid="payments-none-shown">
              {{ nobodyShown }}
            </p>
            <ListFrame
              v-else
              :items="listed"
              :filter-key="listFilterKey"
              :item-key="(vendor) => vendor.email"
              :noun="{ one: 'vendor', many: 'vendors' }"
              testid="payments-list"
            >
              <template #rows="{ rows }">
                <div v-if="onPhone" class="payments-sorting">
                  <label class="payments-sorting-choice">
                    <span class="field-label">Sort by</span>
                    <select
                      class="field field--select"
                      data-testid="payments-sorting-by"
                      :value="sort.key"
                      @change="
                        sortBy(($event.target as HTMLSelectElement).value as PaymentsSortKey)
                      "
                    >
                      <option v-for="column in COLUMNS" :key="column.key" :value="column.key">
                        {{ column.label }}
                      </option>
                    </select>
                  </label>
                  <button
                    type="button"
                    class="btn btn--secondary"
                    data-testid="payments-sorting-order"
                    @click="sortBy(sort.key)"
                  >
                    {{ sort.descending ? 'Descending' : 'Ascending' }}
                    <span aria-hidden="true">{{ sort.descending ? '▼' : '▲' }}</span>
                  </button>
                </div>
                <table role="table" class="payments-table payments-table--vendors">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th
                        v-for="column in COLUMNS"
                        :key="column.key"
                        role="columnheader"
                        scope="col"
                        :aria-sort="ariaSort(column.key)"
                        :class="{ 'payments-amount': column.amount }"
                      >
                        <template v-if="onPhone">{{ column.label }}</template>
                        <button
                          v-else
                          type="button"
                          class="payments-sort"
                          :data-testid="`payments-sort-${column.key}`"
                          @click="sortBy(column.key)"
                        >
                          {{ column.label
                          }}<span
                            v-if="ariaSort(column.key)"
                            class="payments-sort-mark"
                            aria-hidden="true"
                            >{{ sort.descending ? '▼' : '▲' }}</span
                          >
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="vendor in rows"
                      :key="vendor.email"
                      role="row"
                      data-list-row
                      tabindex="-1"
                      class="payments-row"
                      :class="{ 'payments-row--open': vendor.email === drawer.email.value }"
                      :data-email="vendor.email"
                      data-testid="payments-row"
                      @click="drawer.open(vendor.email, 'payment')"
                    >
                      <td role="cell">
                        <button
                          type="button"
                          class="payments-row-open"
                          data-testid="payments-row-open"
                          @click.stop="drawer.open(vendor.email, 'payment')"
                        >
                          <VendorIdentity :email="vendor.email" :names="names" />
                        </button>
                      </td>
                      <td role="cell" class="payments-amount" data-testid="payments-row-owed">
                        <span
                          class="payments-cell-label"
                          aria-hidden="true"
                          data-testid="payments-cell-label"
                          >{{ COLUMNS[1].label }}</span
                        >
                        {{ amount(vendor.owedCents) }}
                      </td>
                      <td role="cell" class="payments-amount" data-testid="payments-row-paid">
                        <span
                          class="payments-cell-label"
                          aria-hidden="true"
                          data-testid="payments-cell-label"
                          >{{ COLUMNS[2].label }}</span
                        >
                        {{ amount(vendor.paidCents) }}
                      </td>
                      <td role="cell" class="payments-amount">
                        <span
                          class="payments-cell-label"
                          aria-hidden="true"
                          data-testid="payments-cell-label"
                          >{{ COLUMNS[3].label }}</span
                        >
                        <span
                          class="chip"
                          :class="balanceChip(vendor.balanceState)"
                          data-testid="payments-row-balance"
                          >{{ balanceText({ ...vendor, currency: found.currency }) }}</span
                        >
                      </td>
                    </tr>
                  </tbody>
                </table>
              </template>
            </ListFrame>
          </section>
        </template>
      </div>
    </MarketFrame>

    <VendorDrawer
      :market="market"
      :details="details"
      :email="drawer.email.value"
      :tab="drawer.tab.value"
      @close="drawer.close()"
      @update:tab="drawer.setTab"
      @payment-changed="paymentsRead.reread()"
    />
  </div>
</template>

<style scoped>
.payments-view {
  width: 100%;
}

.payments-toolbar {
  background-color: var(--mm-white);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.payments-search-label {
  font-size: var(--text-sm);
  color: var(--mm-black);
  opacity: 0.75;
}

.payments-search {
  flex: 1 1 16rem;
  min-width: 0;
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.payments-shown {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.payments-summary {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  white-space: nowrap;
}

.payments-summary-strong {
  font-family: var(--font-display);
  color: var(--mm-green);
  margin: 0 var(--space-hairline);
}

.payments-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: var(--space-6);
  color: var(--mm-black);
}

.payments-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.payments-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 400;
}

.payments-subtitle {
  margin: 0 0 var(--space-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.payments-note {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.payments-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.payments-captions {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.payments-caption {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.payments-figures {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: var(--space-4);
  margin: 0;
}

.payments-figure {
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.payments-figure dt {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.payments-figure dd {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}

.payments-breakdowns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 34rem), 1fr));
  align-items: start;
  gap: var(--space-4);
}

.payments-breakdown {
  min-width: 0;
}

.payments-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}

.payments-table th,
.payments-table td {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--mm-border);
  text-align: left;
  vertical-align: middle;
}

.payments-table thead th {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.payments-table--figures td,
.payments-amount {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.payments-table--figures tbody th {
  font-weight: 400;
}

.payments-table--figures thead th:not(:first-child) {
  text-align: right;
}

.payments-table .payments-amount {
  text-align: right;
}

.payments-table--vendors th:first-child {
  width: 100%;
}

.payments-table--vendors .payments-amount {
  padding-left: var(--space-8);
}

.payments-sort {
  --focus-border-offset: var(--focus-border-width);
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.payments-sort-mark {
  font-size: var(--text-xs);
}

.payments-row {
  cursor: pointer;
}

.payments-row:hover {
  background: var(--mm-beige);
}

.payments-row--open {
  background: var(--on-fill);
  outline: 1px solid var(--mark);
  outline-offset: -1px;
}

.payments-row--open:hover {
  background: var(--on-fill-hover);
}

.payments-row--open .chip {
  background: var(--mm-white);
}

.payments-row--open :deep(.vendor-identity-email) {
  color: var(--mm-text-muted-on-beige);
}

.payments-row-open {
  --focus-border-offset: var(--focus-border-width);
  display: block;
  width: fit-content;
  max-width: 100%;
  min-height: var(--target-min);
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
}

.payments-cell-label {
  display: none;
}

@media (width <= 640px) {
  .payments-toolbar {
    padding-inline: var(--space-4);
  }

  .payments-search {
    flex-basis: 100%;
  }

  .payments-body {
    padding: var(--space-4);
  }

  .payments-figures {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .payments-table,
  .payments-table thead,
  .payments-table tbody,
  .payments-table tr,
  .payments-table th,
  .payments-table td {
    display: block;
  }

  .payments-table tbody tr {
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--mm-border);
  }

  .payments-table th,
  .payments-table td {
    padding: var(--space-1) var(--space-2);
    border-bottom: 0;
  }

  .payments-table tbody td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
  }

  .payments-cell-label {
    display: inline;
    color: var(--mm-text-muted);
  }

  .payments-table tbody th {
    font-weight: 600;
  }

  .payments-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- the utility's own value, not spacing: it pulls the 1px box off the layout */
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .payments-sorting {
    display: flex;
    align-items: flex-end;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-2);
    border-bottom: 1px solid var(--mm-border);
  }

  .payments-sorting-choice {
    flex: 1;
    min-width: 0;
  }

  .payments-table--vendors .payments-amount {
    padding-left: var(--space-2);
  }

  .payments-row--open .payments-cell-label {
    color: var(--mm-text-muted-on-beige);
  }
}
</style>
