<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { FormField, IntakeMode, RejectionQuestion } from '@/assets/types/datatypes';
import ChoiceField from '@/components/ChoiceField.vue';
import HistoryEntries from '@/components/HistoryEntries.vue';
import PagedList from '@/components/PagedList.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import { api } from '@/utils/api';
import { marketPath } from '@/utils/market';
import { findsPerson, PEOPLE_CAP, personOption, vendorOption } from '@/utils/personChoice';
import { useHistoryPages, type HistoryPage } from '@/utils/useHistoryPages';
import { getShortDate } from '@/utils/utils';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { vendorMatches, type VendorNames } from '@/utils/vendorIdentity';
import {
  dayEnds,
  dayStarts,
  ASSIGNMENT_GROUP,
  type HistoryContext,
  type MarketHistoryEntry,
  type MarketHistoryGroup,
} from '@/utils/marketHistory';

const props = defineProps<{
  marketId: string;
  rowLabels?: Readonly<Record<string, string>>;
  path: IntakeMode;
  questions?: readonly RejectionQuestion[];
  fields?: readonly FormField[];
  changesMade?: number;
  vendor?: string | null;
  box?: 'own' | 'parent';
  assignment?: { days: readonly string[]; day?: string };
}>();

const ownVendor = computed(() => props.vendor?.trim().toLowerCase() ?? '');

interface MarketHistoryPage extends HistoryPage {
  vendorNames?: VendorNames;
  actors?: string[];
  groups?: MarketHistoryGroup[];
}

const vendorNames = ref<VendorNames>({});
const actors = ref<string[]>([]);
const groups = ref<MarketHistoryGroup[]>([]);

const actor = ref('');
const whoGroups = computed<PickerGroup[]>(() => [
  { options: [{ value: '', label: 'Anyone' }, ...actors.value.map((a) => personOption(a))] },
]);
const group = ref('');
const marketDay = ref(
  props.assignment?.day && props.assignment.days.includes(props.assignment.day)
    ? props.assignment.day
    : '',
);
const dayGroups = computed<PickerGroup[]>(() => [
  { options: (props.assignment?.days ?? []).map((d) => ({ value: d, label: getShortDate(d) })) },
]);
const vendorText = ref('');
const from = ref('');
const to = ref('');

const labels = computed(() => ({
  ...Object.fromEntries(groups.value.flatMap((g) => g.actions.map((a) => [a.id, a.label]))),
  ...props.rowLabels,
}));

const context = computed<HistoryContext>(() => ({
  names: vendorNames.value,
  labels: labels.value,
  path: props.path,
  own: ownVendor.value,
  questions: props.questions,
  fields: props.fields,
  dayLeads: !!props.assignment,
}));

const seenVendors = ref<Set<string>>(new Set());
const knownVendors = computed(() => [
  ...new Set([...Object.keys(vendorNames.value), ...seenVendors.value]),
]);

function see(page: MarketHistoryEntry[]) {
  const seen = new Set(seenVendors.value);
  for (const entry of page) for (const email of entry.vendors) if (email) seen.add(email);
  seenVendors.value = seen;
}

const vendorGroups = computed<PickerGroup[]>(() => [
  { options: knownVendors.value.map((email) => vendorOption(email, vendorNames.value)) },
]);
const findsVendor = (option: PickerOption, words: string): boolean =>
  vendorMatches(words, option.value, vendorNames.value);

const vendorCandidates = computed(() => {
  const typed = vendorText.value.trim();
  if (!typed) return [];
  const known = knownVendors.value;
  const exact = known.find((email) => email === typed.toLowerCase());
  if (exact) return [exact];
  return known.filter((email) => vendorMatches(typed, email, vendorNames.value));
});

const narrowedTo = computed(() => {
  const typed = vendorText.value.trim();
  if (vendorCandidates.value.length === 1) return vendorCandidates.value[0];
  if (!vendorCandidates.value.length && typed.includes('@')) return typed.toLowerCase();
  return '';
});

const vendorMatchesNobody = computed(
  () => !!vendorText.value.trim() && !narrowedTo.value && !vendorCandidates.value.length,
);

const vendorHint = computed(() =>
  vendorCandidates.value.length > 1 && !narrowedTo.value
    ? `${vendorCandidates.value.length} vendors match. Keep typing, or choose one.`
    : '',
);

const vendorHintId = useId();

const filters = computed(() => ({
  actor: actor.value,
  group: props.assignment ? ASSIGNMENT_GROUP : group.value,
  day: marketDay.value,
  ...(ownVendor.value ? { own: ownVendor.value } : { vendor: narrowedTo.value }),
  since: from.value ? dayStarts(from.value) : '',
  until: to.value ? dayEnds(to.value) : '',
}));

const filtered = computed(
  () =>
    !!(
      actor.value ||
      group.value ||
      marketDay.value ||
      vendorText.value.trim() ||
      from.value ||
      to.value
    ),
);

async function read(before: string | null): Promise<MarketHistoryPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters.value)) if (value) query.set(key, value);
  if (before) query.set('before', before);
  const asked = query.toString();
  const response = await api.get<MarketHistoryPage>(
    `/markets/${encodeURIComponent(props.marketId)}/history${asked ? `?${asked}` : ''}`,
  );
  return response.data;
}

const {
  entries,
  next,
  loading,
  loadingMore,
  loadError,
  firstPages,
  more,
  clear,
  load: readFirst,
} = useHistoryPages<MarketHistoryPage>({
  read,
  firstPage(page) {
    see(page.entries ?? []);
    vendorNames.value = page.vendorNames ?? {};
    actors.value = page.actors ?? [];
    groups.value = page.groups ?? [];
  },
  nextPage(page) {
    see(page.entries ?? []);
    vendorNames.value = { ...vendorNames.value, ...(page.vendorNames ?? {}) };
  },
});

function load() {
  if (vendorMatchesNobody.value) clear();
  else void readFirst();
}

watch(() => props.marketId, load, { immediate: true });
watch(() => props.changesMade, load);
watch(() => [JSON.stringify(filters.value), vendorMatchesNobody.value], load);

function clearFilters() {
  actor.value = '';
  group.value = '';
  marketDay.value = '';
  vendorText.value = '';
  from.value = '';
  to.value = '';
}

function vendorLink(email: string) {
  return { path: marketPath(props.marketId, 'vendors'), query: { vendor: email.toLowerCase() } };
}

const route = useRoute();
const router = useRouter();
const drawer = useVendorDrawer();
const openVendor = computed(() =>
  ownVendor.value && route?.path === router?.resolve(marketPath(props.marketId, 'vendors')).path
    ? (email: string) => drawer.open(email)
    : undefined,
);

const emptyText = computed(() => {
  if (ownVendor.value) return 'Nothing has been recorded about this vendor yet.';
  if (filtered.value) return 'No change matches these filters.';
  return props.assignment
    ? 'No assignments have been changed yet.'
    : 'Nothing has changed on this market yet.';
});
</script>

<template>
  <div class="market-history" data-testid="market-history">
    <div
      v-if="!ownVendor"
      class="history-filters"
      :class="{ 'history-filters--market-day': assignment }"
    >
      <ChoiceField
        v-if="assignment"
        v-model="marketDay"
        class="history-filter history-filter--market-day"
        :groups="dayGroups"
        writes
        label="Market day"
        placeholder="Every market day"
        none-row="Every market day"
        name="market-history-market-day"
        testid="market-history-market-day"
      />
      <SearchPicker
        v-model="actor"
        class="history-filter history-who"
        :groups="whoGroups"
        :finds="findsPerson"
        :cap="PEOPLE_CAP"
        holds-choice
        list-over
        label="Who"
        placeholder="Type an address…"
        testid="market-history-who"
      />
      <label v-if="!assignment" class="history-filter">
        <span class="field-label">Kind of change</span>
        <select
          v-model="group"
          class="field field--select"
          name="market-history-kind"
          data-testid="market-history-kind"
        >
          <option value="">Every kind</option>
          <option v-for="g in groups" :key="g.group" :value="g.group">{{ g.group }}</option>
        </select>
      </label>
      <SearchPicker
        v-model="vendorText"
        class="history-filter history-filter--vendor"
        :groups="vendorGroups"
        :finds="findsVendor"
        :cap="PEOPLE_CAP"
        :described-by="vendorHint ? vendorHintId : undefined"
        accepts-typed
        words-are-value
        list-over
        label="Vendor"
        placeholder="Name or email"
        testid="market-history-vendor"
      />
      <label class="history-filter">
        <span class="field-label">Changed from</span>
        <input
          v-model="from"
          type="date"
          class="field"
          :max="to || undefined"
          name="market-history-from"
          data-testid="market-history-from"
        />
      </label>
      <label class="history-filter">
        <span class="field-label">Changed to</span>
        <input
          v-model="to"
          type="date"
          class="field"
          :min="from || undefined"
          name="market-history-to"
          data-testid="market-history-to"
        />
      </label>
    </div>
    <div v-if="vendorHint || filtered" class="history-filter-notes">
      <p
        v-if="vendorHint"
        :id="vendorHintId"
        class="history-note"
        data-testid="market-history-vendor-hint"
      >
        {{ vendorHint }}
      </p>
      <button
        v-if="filtered"
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="market-history-clear"
        @click="clearFilters"
      >
        Clear filters
      </button>
    </div>

    <p v-if="loading" class="history-note">Loading…</p>
    <ReadFailed
      v-else-if="loadError && !entries.length"
      name="market-history"
      :message="loadError"
      @retry="load"
    />
    <p v-else-if="!entries.length" class="history-note" data-testid="market-history-empty">
      {{ emptyText }}
    </p>

    <PagedList
      v-if="!loading && entries.length"
      :box="box"
      :has-more="!!next"
      :loading="loadingMore"
      :error="loadError"
      label="History"
      testid="market-history"
      @more="more"
    >
      <HistoryEntries
        :key="firstPages"
        :entries="entries"
        testid="market-history"
        :context="context"
        :vendor-link="vendorLink"
        :open-vendor="openVendor"
      />
    </PagedList>
  </div>
</template>

<style scoped>
.market-history {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.history-filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2) var(--space-3);
}

.history-filter {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.history-filter--vendor {
  grid-column: 1 / -1;
}

.history-who :deep(.search-picker-list) {
  width: calc(200% + var(--space-3));
}

.history-filters--market-day .history-who :deep(.search-picker-list) {
  left: auto;
}

@media (width <= 640px) {
  .history-filter--market-day,
  .history-filters--market-day .history-who {
    grid-column: 1 / -1;
  }

  .history-filters--market-day .history-who :deep(.search-picker-list) {
    width: 100%;
  }
}

.history-filter-notes {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.history-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
