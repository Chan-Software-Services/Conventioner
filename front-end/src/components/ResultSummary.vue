<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AssignmentHistoryDialog from '@/components/AssignmentHistoryDialog.vue';
import ResultStatistics from '@/components/ResultStatistics.vue';
import NothingAssigned from '@/components/NothingAssigned.vue';
import type { AssignmentStatistics, Market } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { downloadErrorMessage, saveCsv } from '@/utils/download';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { marketPath } from '@/utils/market';
import { outOfDateLine } from '@/utils/assignmentOutOfDate';
import { hasAssignment, settledBy } from '@/utils/marketPage';
import { withoutQueryKey } from '@/utils/routeQuery';
import { satisfactionPercent } from '@/utils/satisfactionPercent';
import { useResultFilters } from '@/utils/useResultFilters';

const props = defineProps<{ market: Market }>();

const assigned = computed(() => hasAssignment(props.market));
const outOfDate = computed(() =>
  outOfDateLine(props.market.assignmentOutOfDate, props.market.allocation),
);
const mayRun = computed(() => !props.market.assignRefusalReason);
const settled = computed(() => (assigned.value ? null : settledBy(props.market)));
const mayAssign = computed(() => mayTake(props.market, MarketAction.Assign));

const statistics = ref<AssignmentStatistics | null>(null);

const route = useRoute();
const router = useRouter();
const statisticsOpen = computed(() => route.query.stats === 'open');

function toggleStatistics(): void {
  const query = statisticsOpen.value
    ? withoutQueryKey(route.query, 'stats')
    : { ...route.query, stats: 'open' };
  void router.replace({ query });
}

const basis = computed(() =>
  assigned.value
    ? JSON.stringify([
        props.market.id,
        props.market.assignmentObject ?? null,
        props.market.setupObject ?? null,
      ])
    : null,
);

watch(
  basis,
  (now) => {
    const id = props.market.id;
    if (!now) {
      statistics.value = null;
      return;
    }
    api
      .get(`/markets/${encodeURIComponent(id)}/assignment-statistics`)
      .then((response) => {
        if (props.market.id === id) statistics.value = response.data as AssignmentStatistics;
      })
      .catch(() => (statistics.value = null));
  },
  { immediate: true },
);

const satisfaction = computed(() => {
  if (!statistics.value) return '…';
  return satisfactionPercent(statistics.value.satisfactionScore);
});

const unassignedCount = computed(() =>
  statistics.value ? (statistics.value.unassignedVendors?.length ?? 0) : '…',
);

const historyOpen = ref(false);
const { filters } = useResultFilters();
const mayReadHistory = computed(() => mayTake(props.market, MarketAction.ReadHistory));

const mayExport = computed(() => mayTake(props.market, MarketAction.ExportCsv));
const downloadError = ref('');
const isDownloading = ref(false);

async function downloadCsv(): Promise<void> {
  downloadError.value = '';
  isDownloading.value = true;
  try {
    const response = await api.get(
      `/markets/${encodeURIComponent(props.market.id)}/assignment-csv`,
      { responseType: 'blob' },
    );
    saveCsv(response, `${props.market.name || 'market'}_assigned.csv`);
  } catch (err: unknown) {
    downloadError.value = await downloadErrorMessage(err, 'The CSV was not downloaded.');
  } finally {
    isDownloading.value = false;
  }
}
</script>

<template>
  <div class="result-summary">
    <p v-if="outOfDate" class="note" data-testid="assignment-out-of-date">
      {{ outOfDate }}
      <RouterLink :to="marketPath(market.id, 'settings')">Allocate tables again</RouterLink>
      to bring the result up to date.
    </p>

    <div
      class="result-head"
      :class="{ 'result-strip': assigned }"
      :data-testid="assigned ? 'result-strip' : undefined"
    >
      <template v-if="assigned">
        <span class="result-figure" data-testid="result-approved-assigned">
          <strong>{{ statistics?.totalAssignedVendors ?? '…' }}</strong> of
          {{ statistics?.totalVendors ?? '…' }} approved applicants assigned
        </span>
        <span class="result-figure" data-testid="result-tables-used">
          <strong>{{ statistics?.totalAssignedTables ?? '…' }}</strong> of
          {{ statistics?.totalTables ?? '…' }} table-days used
        </span>
        <RouterLink
          class="result-figure result-link"
          :to="{ path: marketPath(market.id, 'vendors'), query: { show: 'unassigned' } }"
          data-testid="result-unassigned-link"
        >
          <span>
            <strong>{{ unassignedCount }}</strong>
            unassigned
          </span>
        </RouterLink>
        <span class="result-figure">
          <strong data-testid="assignment-satisfaction-score">{{ satisfaction }}</strong>
          satisfaction
        </span>
      </template>
      <p v-else-if="settled" class="note" data-testid="result-empty">
        Nobody has a table.
        {{
          settled === 'results'
            ? 'Results are published, so tables are not allocated again'
            : 'The table allocation for this market is settled, so tables are not allocated again'
        }}{{ mayAssign ? ': assign each one below by hand.' : '.' }}
      </p>
      <NothingAssigned v-else :market="market" testid="result-empty">
        <span v-if="mayRun" data-testid="result-pin-before-run">
          Anyone you assign below first keeps their table: allocating tables assigns everyone else
          around them.
        </span>
      </NothingAssigned>
      <span v-if="assigned || mayReadHistory" class="result-actions">
        <button
          v-if="assigned"
          type="button"
          class="btn btn--secondary"
          :aria-expanded="statisticsOpen"
          data-testid="result-statistics-button"
          @click="toggleStatistics"
        >
          Statistics
        </button>
        <button
          v-if="mayReadHistory"
          type="button"
          class="btn btn--secondary"
          data-testid="result-history-button"
          @click="historyOpen = true"
        >
          Assignment history
        </button>
        <button
          v-if="assigned && mayExport"
          type="button"
          class="btn btn--secondary"
          :disabled="isDownloading"
          data-testid="result-download-csv-button"
          @click="downloadCsv"
        >
          {{ isDownloading ? 'Downloading…' : 'Download CSV' }}
        </button>
      </span>
    </div>

    <p v-if="assigned" class="result-definition" data-testid="result-definition">
      A table-day is one table on one market date. Satisfaction is the share of the dates vendors
      asked for, and could have had, that they got.
    </p>
    <ResultStatistics v-if="assigned && statisticsOpen && statistics" :statistics="statistics" />
    <p v-if="downloadError" class="result-error" data-testid="result-download-error">
      {{ downloadError }}
    </p>
    <AssignmentHistoryDialog
      v-if="mayReadHistory"
      :open="historyOpen"
      :market="market"
      :date="filters.date"
      @close="historyOpen = false"
    />
  </div>
</template>

<style scoped>
.result-summary {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.result-head:not(.result-strip) {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.result-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-6);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.result-figure strong {
  font-size: var(--text-lg);
}

.result-link {
  color: var(--mm-black);
  text-decoration: underline;
  text-underline-offset: var(--space-hairline);
}

.result-actions {
  margin-left: auto;
  display: flex;
  gap: var(--space-2);
}

.result-definition {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.result-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

@media (width <= 640px) {
  .result-strip {
    display: grid;
    grid-auto-rows: minmax(var(--target-min), auto);
    align-items: center;
    row-gap: 0;
  }

  .result-link {
    align-self: stretch;
    justify-self: start;
    display: flex;
    align-items: center;
  }

  .result-actions {
    flex-wrap: wrap;
    margin-left: 0;
    padding-block: var(--space-2);
  }
}
</style>
