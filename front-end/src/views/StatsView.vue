<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';
import { applicantStats } from '@/utils/applicantStats';
import { appliedOverTime } from '@/utils/appliedOverTime';
import { ANSWER_GROUPS, answerGroup, questionLedgers } from '@/utils/answerCounts';
import { fetchMarketStats } from '@/utils/marketStats';
import { checkInRows } from '@/utils/checkInRows';
import { fillGrid } from '@/utils/fillGrid';
import { moneyCard } from '@/utils/moneyCard';
import { roomCards } from '@/utils/roomRows';
import { statsHeadlines } from '@/utils/statsHeadlines';
import { useOpenMarket } from '@/utils/openMarket';
import { useServerRead } from '@/utils/useServerRead';
import BarLedger from '@/components/BarLedger.vue';
import ColumnChart from '@/components/charts/ColumnChart.vue';
import FillGrid from '@/components/charts/FillGrid.vue';
import MeterBar from '@/components/charts/MeterBar.vue';
import SplitBar from '@/components/charts/SplitBar.vue';
import MarketFrame from '@/components/MarketFrame.vue';

const route = useRoute();
const router = useRouter();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

const figuresRead = useServerRead(() => marketId.value || null, fetchMarketStats, {
  failure: 'The figures could not be counted.',
});
const figures = figuresRead.data;
const errorMessage = computed(() =>
  figuresRead.phase.value === 'failed' ? figuresRead.sentence.value : '',
);

const stats = computed(() =>
  figures.value ? applicantStats(figures.value.applicants, marketId.value) : null,
);
const overTime = computed(() =>
  figures.value && market.value
    ? appliedOverTime(figures.value.applicants, market.value.phase ?? '')
    : null,
);
const overTimeColumns = computed(() =>
  (overTime.value?.buckets ?? []).map((bucket) => ({ ...bucket, key: bucket.start })),
);
const room = computed(() =>
  figures.value ? roomCards(figures.value.room, figures.value.applicants.total > 0) : [],
);
const fill = computed(() => (figures.value ? fillGrid(figures.value.fill) : null));
const moneyFigures = computed(() =>
  figures.value ? moneyCard(figures.value.headlines.money, marketId.value) : null,
);
const checkIn = computed(() =>
  figures.value ? checkInRows(figures.value.checkIn, marketId.value) : null,
);
const answers = computed(() => figures.value?.answers ?? null);
const headlines = computed(() =>
  figures.value && market.value
    ? statsHeadlines(market.value.phase ?? '', figures.value, marketId.value)
    : [],
);

const AMOUNTS = new Set(['stillOwed', 'paid']);

function toSection(id: string): void {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView({ block: 'start' });
  section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
}

const among = computed(() => answerGroup(route.query.among));
const amongGroup = computed(() => ANSWER_GROUPS.find((group) => group.id === among.value)!);
function narrowTo(group: string) {
  const query: LocationQuery = { ...route.query };
  if (group === 'all') delete query.among;
  else query.among = group;
  void router.replace({ query });
}
const ledgers = computed(() => (answers.value ? questionLedgers(answers.value, among.value) : []));
const ANSWERS_SHOWN = 8;
const NOBODY: Record<string, string> = {
  approved: 'Nobody is approved yet.',
  assigned: 'Nobody is assigned yet.',
};
</script>

<template>
  <MarketFrame :market="market" @retry="figuresRead.reread()">
    <div class="stats">
      <ul
        v-if="headlines.length"
        class="stats-strip"
        aria-label="The market at a glance"
        data-testid="stats-headlines"
      >
        <li
          v-for="tile in headlines"
          :key="tile.id"
          :class="{ 'stats-strip-amount': AMOUNTS.has(tile.id) }"
          :data-testid="`stats-headline-${tile.id}`"
        >
          <RouterLink
            v-if="tile.link && 'route' in tile.link"
            :to="tile.link.route"
            class="stats-tile stats-tile--link"
          >
            <strong class="stats-tile-figure" data-testid="stats-headline-figure">{{
              tile.figure
            }}</strong>
            {{ ' ' }}<span class="stats-tile-words">{{ tile.words }}</span>
          </RouterLink>
          <a
            v-else-if="tile.link"
            :href="`#${tile.link.section}`"
            class="stats-tile stats-tile--link"
            @click.prevent="toSection(tile.link.section)"
          >
            <strong class="stats-tile-figure" data-testid="stats-headline-figure">{{
              tile.figure
            }}</strong>
            {{ ' ' }}<span class="stats-tile-words">{{ tile.words }}</span>
          </a>
          <div v-else class="stats-tile">
            <strong class="stats-tile-figure" data-testid="stats-headline-figure">{{
              tile.figure
            }}</strong>
            {{ ' ' }}<span class="stats-tile-words">{{ tile.words }}</span>
          </div>
        </li>
      </ul>
      <section class="stats-section" aria-labelledby="stats-applicants-title">
        <h2 id="stats-applicants-title" class="stats-title">Who applied</h2>
        <p v-if="errorMessage" class="stats-error" role="alert" data-testid="stats-error">
          {{ errorMessage }}
        </p>
        <p v-else-if="!stats" class="stats-note" data-testid="stats-counting">Counting…</p>
        <p v-else-if="!stats.total" class="stats-note" data-testid="stats-applicants-none">
          Nobody has applied yet.
        </p>
        <template v-else>
          <p class="stats-total" data-testid="stats-applicants-total">
            <strong>{{ stats.total }}</strong>
            {{ stats.total === 1 ? 'application' : 'applications' }} in all<template
              v-if="stats.addedByHand"
              >, {{ stats.addedByHand }} of them added by hand</template
            >
          </p>
          <div class="stats-ledgers">
            <ColumnChart
              v-if="overTime"
              class="stats-wide"
              title="When they applied"
              :columns="overTimeColumns"
              :summary="overTime.summary"
              :numbers="overTime.unit === 'day' ? 'Numbers by day' : 'Numbers by week'"
              :key-head="overTime.unit === 'day' ? 'Day' : 'Week'"
              count-head="Applications"
              testid="stats-over-time"
              data-testid="stats-over-time"
            />
            <SplitBar
              class="stats-wide"
              title="Where the review stands"
              :parts="stats.byStatus"
              whole="applications"
              testid="stats-status"
              data-testid="stats-by-status"
            />
          </div>
        </template>
      </section>
      <section
        v-if="room.length"
        id="stats-room"
        class="stats-section"
        aria-labelledby="stats-room-title"
        data-testid="stats-room"
      >
        <h2 id="stats-room-title" class="stats-title" tabindex="-1">Room</h2>
        <div class="stats-ledgers">
          <div
            v-for="card in room"
            :key="card.id"
            class="stats-card"
            :data-testid="`stats-room-${card.id}`"
          >
            <h3>{{ card.title }}</h3>
            <ul class="stats-meters">
              <li v-for="row in card.rows" :key="row.key">
                <MeterBar
                  :label="row.label"
                  :words="row.words"
                  :value="row.asked"
                  :mark="row.tables"
                  :scale="card.scale"
                  testid="stats-room-row"
                  data-testid="stats-room-row"
                  :data-key="row.key"
                />
              </li>
            </ul>
            <p v-if="card.note" class="stats-card-note">{{ card.note }}</p>
          </div>
        </div>
      </section>
      <section
        v-if="fill"
        class="stats-section"
        aria-labelledby="stats-fill-title"
        data-testid="stats-fill"
      >
        <h2 id="stats-fill-title" class="stats-title">How full</h2>
        <FillGrid
          class="stats-fill-card"
          title="Tables used of each section's tables, each day"
          :grid="fill"
          testid="stats-fill"
        />
      </section>
      <section
        v-if="moneyFigures"
        class="stats-section"
        aria-labelledby="stats-money-title"
        data-testid="stats-money"
      >
        <h2 id="stats-money-title" class="stats-title">Money</h2>
        <div class="stats-ledgers">
          <div class="stats-card stats-money-card" data-testid="stats-money-card">
            <h3>Owed and paid</h3>
            <dl class="stats-money">
              <div
                v-for="figure in moneyFigures.figures"
                :key="figure.id"
                class="stats-money-figure"
                :data-testid="`stats-money-${figure.id}`"
              >
                <dt>{{ figure.label }}</dt>
                <dd>
                  <RouterLink v-if="figure.to" :to="figure.to" class="stats-money-link">{{
                    figure.amount
                  }}</RouterLink>
                  <template v-else>{{ figure.amount }}</template>
                </dd>
              </div>
            </dl>
            <MeterBar
              label="Collected"
              :words="moneyFigures.bar.words"
              :value="moneyFigures.bar.value"
              :mark="moneyFigures.bar.mark"
              :scale="moneyFigures.bar.scale"
              testid="stats-money-bar"
            />
          </div>
        </div>
      </section>
      <section
        v-if="checkIn"
        class="stats-section"
        aria-labelledby="stats-check-in-title"
        data-testid="stats-check-in"
      >
        <h2 id="stats-check-in-title" class="stats-title">Check-in</h2>
        <div class="stats-ledgers">
          <div class="stats-card" data-testid="stats-check-in-card">
            <h3>Checked in each day</h3>
            <ul class="stats-meters">
              <li v-for="row in checkIn.rows" :key="row.key">
                <MeterBar
                  :label="row.label"
                  :words="row.words"
                  :value="row.checkedIn"
                  :mark="row.mark"
                  :scale="checkIn.scale"
                  testid="stats-check-in-row"
                  data-testid="stats-check-in-row"
                  :data-key="row.key"
                >
                  <template v-if="row.missing" #default>
                    <RouterLink
                      v-if="row.missing.to"
                      :to="row.missing.to"
                      class="link-alone stats-missing"
                      data-testid="stats-check-in-missing"
                      >{{ row.missing.words }}</RouterLink
                    >
                    <span v-else class="stats-missing" data-testid="stats-check-in-missing">{{
                      row.missing.words
                    }}</span>
                  </template>
                </MeterBar>
              </li>
            </ul>
          </div>
        </div>
      </section>
      <section
        v-if="answers?.groups.all"
        class="stats-section"
        aria-labelledby="stats-answers-title"
        data-testid="stats-answers"
      >
        <h2 id="stats-answers-title" class="stats-title">What they answered</h2>
        <p v-if="!answers.questions.length" class="stats-note" data-testid="stats-answers-none">
          The form asks no question with choices to count.
        </p>
        <template v-else>
          <div class="stats-among">
            <div class="stats-among-switch" role="group" aria-label="Count the answers of">
              <button
                v-for="group in ANSWER_GROUPS"
                :key="group.id"
                type="button"
                class="btn btn--compact"
                :class="group.id === among ? 'btn--primary' : 'btn--secondary'"
                :aria-pressed="group.id === among"
                :data-words="group.label"
                :data-testid="`stats-among-${group.id}`"
                @click="narrowTo(group.id)"
              >
                {{ group.label }}
              </button>
            </div>
            <span class="stats-among-count" data-testid="stats-among-count">
              {{ answers.groups[among] }} of {{ answers.groups.all }}
            </span>
          </div>
          <p v-if="!answers.groups[among]" class="stats-note" data-testid="stats-among-nobody">
            {{ NOBODY[among] }}
          </p>
          <div v-else class="stats-ledgers">
            <BarLedger
              v-for="ledger in ledgers"
              :key="ledger.key"
              :title="ledger.title"
              :rows="ledger.rows"
              testid="stats-answer"
              :whole="amongGroup.whole"
              :fold="ANSWERS_SHOWN"
              data-testid="stats-question"
              :data-key="ledger.key"
            />
          </div>
        </template>
      </section>
    </div>
  </MarketFrame>
</template>

<style scoped>
.stats {
  container: stats / inline-size;
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: var(--space-6);
  color: var(--mm-black);
}

.stats-strip {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.stats-tile {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  height: 100%;
  min-height: var(--target-min);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  color: var(--mm-black);
}

.stats-tile-figure {
  font-family: var(--font-display);
  font-size: var(--text-2xl);
  font-weight: 400;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.stats-tile-words {
  font-size: var(--text-sm);
}

.stats-tile--link {
  text-decoration: none;
}

.stats-tile--link .stats-tile-figure {
  color: var(--mm-text-link);
}

.stats-tile--link:hover {
  background: var(--mm-white-hover);
}

.stats-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  scroll-margin-top: calc(var(--banner-h) + var(--market-frame-h) + var(--space-3));
}

.stats-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 400;
}

.stats-total {
  margin: 0;
  font-size: var(--text-sm);
}

.stats-total strong {
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}

.stats-ledgers {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: var(--space-4);
}

@container stats (width >= 48rem) {
  .stats-ledgers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.stats-wide {
  grid-column: 1 / -1;
}

.stats .stats-fill-card {
  width: 100%;
}

@container stats (width >= 48rem) {
  .stats .stats-fill-card {
    width: fit-content;
  }
}

.stats-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
}

.stats-card h3 {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.stats-meters {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.stats-money-card {
  container: stats-money / inline-size;
}

.stats-money {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-1);
  margin: 0;
}

.stats-money-figure {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--space-3);
}

.stats-money-figure dt {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.stats-money-figure dd {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}

@container stats-money (width >= 24rem) {
  .stats-money {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .stats-money-figure {
    display: block;
  }

  .stats-money-figure dt {
    font-size: var(--text-xs);
  }
}

.stats-money-link {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  color: var(--mm-text-link);
  text-decoration: none;
}

.stats-money-link:hover {
  text-decoration: underline;
}

.stats-missing {
  font-weight: 600;
}

.stats-card-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.stats-among {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.stats-among-switch {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.stats-among-switch .btn {
  min-width: var(--target-min);
}

.stats-among-count {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  font-variant-numeric: tabular-nums;
}

.stats-note {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.stats-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

@media (width <= 640px) {
  .stats {
    padding: var(--space-4);
  }

  .stats-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-flow: row;
    gap: var(--space-2);
  }

  .stats-tile {
    padding: var(--space-2) var(--space-3);
  }

  .stats-tile-figure {
    font-size: var(--text-xl);
  }

  .stats-strip-amount,
  .stats-strip > li:last-child:nth-child(odd),
  .stats-strip > li:nth-child(odd):has(+ .stats-strip-amount) {
    grid-column: 1 / -1;
  }
}
</style>
