<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { MarketPhase, type Market, type Organization } from '@/assets/types/datatypes';
import { getApiErrorMessage } from '@/utils/api';
import { fetchMarkets, openMarket } from '@/utils/market';
import { forgetLastMarket, lastMarketId } from '@/utils/lastMarket';
import { fetchOrganizations } from '@/utils/organizations';
import { fetchInvitations, waitingLine } from '@/utils/invitations';
import { phaseLabel } from '@/utils/phase';
import {
  FILTERABLE_PHASES,
  MARKET_SORTS,
  type MarketListQuery,
  type MarketSort,
  localToday,
  marketListQueryFromRoute,
  marketListQueryToRoute,
  viewMarkets,
} from '@/utils/marketList';
import ListFrame, { LIST_FIND_FROM } from '@/components/ListFrame.vue';
import MarketSummaryCard from '@/components/MarketSummaryCard.vue';
import PhaseBadge from '@/components/PhaseBadge.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import NewMarketOverlay from './NewMarketOverlay.vue';
import ManageMarketOverlay from './ManageMarketOverlay.vue';

const route = useRoute();
const router = useRouter();
const markets = ref<Market[]>([]);
const organizations = ref<Organization[]>([]);
/** False while they are loading, or when they failed to: an organization filter cannot then be
 * told from a stale one, so the address's is kept rather than dropped (see `queryFromAddress`). */
const organizationsLoaded = ref(false);
/**
 * Whether the reader may make a market: an organization of theirs is approved (T832). Said only
 * once the organizations are read, so while the read is out or has failed "New market" is drawn
 * as it was, since the server's refusal says the same sentence.
 */
const mayCreateMarkets = computed(
  () => !organizationsLoaded.value || organizations.value.some((org) => org.approved),
);
const organizationIds = computed(() => organizations.value.map((org) => org.id));
/** The viewer's calendar day, re-read on every load, which splits upcoming markets from past. */
const today = ref(localToday());
const loading = ref(true);
const errorMessage = ref('');
const newOpen = ref(false);
const manageOpen = ref(false);
const manageMarket = ref<Market | null>(null);

/**
 * Which market this browser last opened: an id, never a copy (E21/F02/S05). What that market is
 * called now, and whether it still exists for this account, is the server's to say.
 */
const rememberedId = ref(lastMarketId());
/**
 * Whether this account is known to have had a market, so "You have not set up a market yet" is
 * never said to someone who has. Asked of the server's answers and the pointer, since a browser
 * that opened none says nothing of the account (E14/F01/S02).
 */
const hadAMarket = ref(rememberedId.value !== null);
/** Whether the page's first answer found the remembered market gone. */
const rememberedIsGone = ref(false);
let answered = false;

/**
 * Takes the first successful answer as the news that a remembered market has gone, said once and
 * then forgotten, so the next visit is silent. A later answer drops the line with no note, since
 * the organizer may just have deleted that market in Manage on this page.
 */
function readTheAnswer(loaded: Market[]) {
  const firstAnswer = !answered;
  answered = true;
  if (loaded.length > 0) hadAMarket.value = true;
  if (rememberedId.value === null || loaded.some((m) => m.id === rememberedId.value)) return;
  forgetLastMarket();
  rememberedId.value = null;
  rememberedIsGone.value = firstAnswer;
}

/** The line above the finder, which the list's own filters do not touch. */
const previouslyOpened = computed(() =>
  markets.value.length > 1
    ? (markets.value.find((m) => m.id === rememberedId.value) ?? null)
    : null,
);
/**
 * The note's words, which follow the list as it is re-read. There are none while the page shows no
 * answer: a re-read that keeps the list keeps the note too, so nothing moves under the organizer.
 */
const goneNote = computed(() => {
  const noAnswer = errorMessage.value || (loading.value && markets.value.length === 0);
  if (!rememberedIsGone.value || noAnswer) return null;
  return markets.value.length > 0
    ? 'The market you last opened is no longer available. Your other markets are still here.'
    : 'The market you last opened is no longer available, and there are no others.';
});

/**
 * How many invitations wait for this address (T538), read beside the markets and again with them,
 * so the line follows an invitation answered on the Invitations page. A read that fails says
 * nothing: the line is a pointer, and the markets load as before. The newest read wins.
 */
const invitationsWaiting = ref(0);
let latestInvitationsRead = 0;
async function readInvitations() {
  const thisRead = ++latestInvitationsRead;
  let count = 0;
  try {
    count = (await fetchInvitations()).length;
  } catch {
    count = 0;
  }
  if (thisRead === latestInvitationsRead) invitationsWaiting.value = count;
}

async function loadMarkets() {
  void readInvitations();
  loading.value = true;
  errorMessage.value = '';
  today.value = localToday();
  try {
    // Together, so the list is never shown narrowed by an organization filter that cannot yet be
    // judged. The organizations only fill the filter: failing to load them leaves the list whole
    // rather than failing the page.
    const [loadedMarkets, loadedOrganizations] = await Promise.all([
      fetchMarkets(),
      fetchOrganizations().then(
        (orgs) => ({ ok: true, orgs }),
        () => ({ ok: false, orgs: [] as Organization[] }),
      ),
    ]);
    readTheAnswer(loadedMarkets);
    markets.value = loadedMarkets;
    organizations.value = [...loadedOrganizations.orgs].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    organizationsLoaded.value = loadedOrganizations.ok;
  } catch (err) {
    errorMessage.value = getApiErrorMessage(err, 'The markets could not be loaded.');
    markets.value = [];
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadMarkets();
});

/*
 * The page's address holds the search, the filters and the order (E25/F01/S01), so Back from an
 * opened market returns to the same narrowed list.
 *
 * The page works from ONE local copy, `query`, and the address follows it. Each change is a single
 * `router.replace` built from that copy, never from the address: a replace resolves a tick later,
 * so building from the address let a second change in the same tick (Clear filters emptying the
 * search box and the filters together) write back the filters the first had just cleared. The copy
 * is only re-read from the address when the address moves on its own - Back, a link, a reload.
 */
const queryFromAddress = computed(() =>
  marketListQueryFromRoute(route.query, organizationsLoaded.value ? organizationIds.value : null),
);
const query = ref<MarketListQuery>(queryFromAddress.value);
watch(queryFromAddress, (fromAddress) => {
  if (JSON.stringify(fromAddress) !== JSON.stringify(query.value)) query.value = fromAddress;
});

function setQuery(change: Partial<MarketListQuery>) {
  query.value = { ...query.value, ...change };
  router.replace({ query: marketListQueryToRoute(query.value) });
}

const visibleMarkets = computed(() => viewMarkets(markets.value, query.value, today.value));
const narrowed = computed(
  () =>
    query.value.search.trim() !== '' ||
    !!query.value.organizationId ||
    query.value.phases.length > 0,
);
const marketsWord = computed(() => (markets.value.length === 1 ? 'market' : 'markets'));

/**
 * The cards are a `ListFrame` with no `finds` (T223, L12): the finder above is the page's own and
 * stays where it is, so the frame only caps them at 50, and every control that narrows or orders
 * them goes back to the first page.
 */
const MARKET = { one: 'market', many: 'markets' };
const listFilterKey = computed(() =>
  JSON.stringify([
    query.value.search.trim(),
    query.value.organizationId,
    query.value.phases,
    query.value.sort,
  ]),
);

/**
 * The search, drawn as `ListFrame` draws its field: once the account has more than
 * `LIST_FIND_FROM` markets, while it holds words, which could not be cleared without it, and while
 * it has the focus, until the markets are next read with the focus elsewhere, so clearing it never
 * drops the caret and nothing moves under the press that took the focus away.
 */
const searchField = ref<HTMLInputElement>();
const searchKept = ref(false);
const showsSearch = computed(
  () => markets.value.length > LIST_FIND_FROM || query.value.search !== '' || searchKept.value,
);
watch(
  () => markets.value.map((m) => m.id).join('\n'),
  () => {
    searchKept.value = !!searchField.value && document.activeElement === searchField.value;
  },
);

/**
 * A phase as the filter names it. The list holds markets of both paths, and the stage is Review on
 * a Google Form market and Applications on the other (E38/F04/S01), so its toggle names both.
 */
function filterLabel(phase: MarketPhase): string {
  return phase === MarketPhase.Applications ? 'Applications / Review' : phaseLabel(phase);
}

function togglePhase(phase: MarketPhase) {
  const phases = query.value.phases.includes(phase)
    ? query.value.phases.filter((p) => p !== phase)
    : [...query.value.phases, phase];
  setQuery({ phases });
}

function clearFilters() {
  setQuery({ search: '', organizationId: null, phases: [] });
}

function handleOpen(market: Market) {
  openMarket(router, market);
}

function handleManage(market: Market) {
  manageMarket.value = market;
  manageOpen.value = true;
}

function handleManageClose() {
  manageOpen.value = false;
  manageMarket.value = null;
  loadMarkets();
}

function handleNewClose() {
  newOpen.value = false;
  loadMarkets();
}
</script>

<template>
  <div class="markets-view">
    <div class="header">
      <h1>Markets</h1>
      <button
        v-if="mayCreateMarkets"
        class="new-market-button"
        @click="newOpen = true"
        data-testid="markets-create-button"
      >
        New market
      </button>
    </div>

    <div class="markets-block">
      <p
        v-if="invitationsWaiting > 0"
        class="note opening-line"
        data-testid="markets-invitations-waiting"
      >
        {{ waitingLine(invitationsWaiting) }}
        <RouterLink to="/invitations">See invitations</RouterLink>
      </p>
      <p v-if="!mayCreateMarkets" class="note opening-line" data-testid="markets-only-approved">
        Only approved organizations create markets.
      </p>
      <!-- With the list, so nothing moves when the answer lands; the finder arrives under it. -->
      <p v-if="goneNote" class="note opening-line" data-testid="markets-last-market-gone">
        {{ goneNote }}
      </p>
      <button
        v-else-if="previouslyOpened"
        type="button"
        class="previously-opened opening-line"
        data-testid="markets-previously-opened"
        @click="handleOpen(previouslyOpened)"
      >
        <span class="previously-opened-label">Previously opened</span>
        <span class="previously-opened-name" :title="previouslyOpened.name">
          {{ previouslyOpened.name }}
        </span>
        <PhaseBadge
          class="previously-opened-phase"
          :phase="previouslyOpened.phase"
          :intake-mode="previouslyOpened.intakeMode"
        />
        <IconExpandDown class="previously-opened-go" aria-hidden="true" />
      </button>

      <!-- Only before the first answer: a re-read after a dialog closes keeps the list and the finder
           on screen, rather than unmounting the control the organizer was using. -->
      <p v-if="loading && markets.length === 0" class="empty-state">Loading markets...</p>
      <ReadFailed
        v-else-if="errorMessage"
        name="markets"
        :message="errorMessage"
        @retry="loadMarkets"
      />
      <!-- "New market" in the header is the step this names, so it carries no button of its own. -->
      <p
        v-else-if="markets.length === 0 && !hadAMarket && mayCreateMarkets"
        class="note"
        data-testid="markets-no-market-yet"
      >
        You have not set up a market yet. Every market belongs to an organization - if you are not
        in one yet, create it under <RouterLink to="/organizations">Organizations</RouterLink>
        first.
      </p>
      <p
        v-else-if="markets.length === 0 && !rememberedIsGone && hadAMarket"
        class="empty-state"
        data-testid="markets-empty"
      >
        No markets found
      </p>
      <template v-else-if="markets.length > 0">
        <div class="finder" role="search" aria-label="Find a market" data-testid="markets-finder">
          <div class="finder-row">
            <label v-if="showsSearch" class="finder-search">
              <span class="field-label">Search</span>
              <input
                ref="searchField"
                :value="query.search"
                type="search"
                name="search"
                class="field"
                placeholder="Market name"
                autocomplete="off"
                data-testid="markets-search-input"
                @focus="searchKept = true"
                @input="setQuery({ search: ($event.target as HTMLInputElement).value })"
              />
            </label>
            <label>
              <span class="field-label">Organization</span>
              <select
                name="organization"
                autocomplete="off"
                class="field field--select"
                :value="query.organizationId ?? ''"
                data-testid="markets-org-select"
                @change="
                  setQuery({ organizationId: ($event.target as HTMLSelectElement).value || null })
                "
              >
                <option value="">All organizations</option>
                <option v-for="org in organizations" :key="org.id" :value="org.id">
                  {{ org.name }}
                </option>
              </select>
            </label>
            <label>
              <span class="field-label">Sort by</span>
              <select
                name="sort"
                class="field field--select"
                :value="query.sort"
                data-testid="markets-sort-select"
                @change="
                  setQuery({ sort: ($event.target as HTMLSelectElement).value as MarketSort })
                "
              >
                <option v-for="sort in MARKET_SORTS" :key="sort.value" :value="sort.value">
                  {{ sort.label }}
                </option>
              </select>
            </label>
          </div>
          <div class="phase-filter" role="group" aria-labelledby="markets-phase-label">
            <span id="markets-phase-label" class="field-label">Phase</span>
            <div class="phase-toggles">
              <button
                v-for="phase in FILTERABLE_PHASES"
                :key="phase"
                type="button"
                class="btn btn--compact btn--secondary phase-toggle"
                :aria-pressed="query.phases.includes(phase)"
                :data-testid="`markets-phase-toggle-${phase}`"
                @click="togglePhase(phase)"
              >
                {{ filterLabel(phase) }}
              </button>
            </div>
          </div>
        </div>

        <p class="result-count" aria-live="polite" data-testid="markets-result-count">
          <template v-if="narrowed">{{ visibleMarkets.length }} of </template>{{ markets.length }}
          {{ marketsWord }}
        </p>

        <div v-if="visibleMarkets.length === 0" class="no-match" data-testid="markets-no-match">
          <p class="empty-state">No markets match these filters</p>
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="markets-clear-filters-button"
            @click="clearFilters"
          >
            Clear filters
          </button>
        </div>
        <ListFrame
          v-else
          :items="visibleMarkets"
          :filter-key="listFilterKey"
          :item-key="(market) => market.id"
          :noun="MARKET"
          testid="markets-list"
        >
          <template #rows="{ rows }">
            <div class="markets-container">
              <MarketSummaryCard
                v-for="market in rows"
                :key="market.id"
                :market="market"
                data-list-row
                tabindex="-1"
                @open="handleOpen(market)"
                @manage="handleManage(market)"
              />
            </div>
          </template>
        </ListFrame>
      </template>
    </div>

    <NewMarketOverlay @newClose="handleNewClose" :newOpen="newOpen" />
    <ManageMarketOverlay
      :manageOpen="manageOpen"
      :market="manageMarket"
      @manageClose="handleManageClose"
    />
  </div>
</template>

<style scoped>
/* A list column of the list width, centred, growing to its content while the page scrolls
   (E16/F03). It was full-bleed, which is how a market name came to be capped at 320px inside an
   1840px row with 1,455px of the row left empty. */
.markets-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--list-max);
  margin: 0 auto;
  padding: var(--space-8);
}

/* On a phone the gutter narrows, as the door's does, and stays on both sides (T142). */
@media (width <= 640px) {
  .markets-view {
    padding: var(--space-4);
  }
}

.header {
  display: flex;
  flex-direction: row;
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

.new-market-button {
  --focus-border: var(--focus-border-on-fill);
  /* A thumb's 44px on a phone; a desk's padding is taller than its target already. */
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-6);
  background: var(--mm-green);
  color: var(--mm-white);
  border: none;
  border-radius: var(--radius-control);
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 400;
  box-shadow: var(--shadow-card);
}

/* Darker under the pointer, never dimmed (T229): opacity 0.9 took its white words to 3.81:1. */
.new-market-button:hover {
  background: var(--mm-green-hover);
  box-shadow: var(--shadow-card);
}

/* Pressed a step past its hover, as a `.btn` is: on a phone it is what shows the tap. */
.new-market-button:active {
  background: var(--mm-green-pressed);
}

.markets-block {
  padding-top: var(--space-6);
}

.opening-line {
  margin-bottom: var(--space-4);
}

/* One control, its whole width opening the market, a phone's or a desk's 44px. It is not a result
   of the finder under it, so it wears a control's edge rather than a card's. */
.previously-opened {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 44px;
  padding: 0 var(--space-3);
  background: var(--mm-white);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  color: var(--mm-black);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease-in-out;
}

.previously-opened:hover {
  border-color: var(--mm-green);
}

.previously-opened-label {
  flex: none;
  color: var(--mm-text-muted);
}

.previously-opened-name {
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.previously-opened-phase {
  flex: none;
}

.previously-opened-go {
  flex: none;
  width: 16px;
  height: 16px;
  margin-left: auto;
  color: var(--mm-text-muted);
  transform: rotate(-90deg);
}

/* The name keeps the room on a phone, the phase being on its card in the list below. */
@media (width <= 640px) {
  .previously-opened-phase {
    display: none;
  }
}

.empty-state {
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

/* The finder: search, organization and sort on one row that wraps when the room runs out, the
   phase toggles under it. Every control is a primitive; all this decides is where they sit. */
.finder {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.finder-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.finder-search {
  flex: 1 1 240px;
  min-width: 0;
}

.phase-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/* The size of a list frame's count line, which stands under it once the cards pass 50 (T223). */
.result-count {
  margin: var(--space-4) 0 var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.no-match {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
}

.no-match .empty-state {
  margin: 0;
}

.markets-container {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}
</style>
