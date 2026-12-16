<script setup lang="ts">
/**
 * A market's requests (T874), the Assignment tab's fifth page: every vendor's answer to "Anything
 * else you need from us?" in one list, instead of one vendor at a time in the drawer, on the review
 * card and at the door.
 *
 * Two sections, what is still to handle and what has been handled, each row the vendor, their
 * words, the organizer's note on them if there is one, and who handled it and when. A request is
 * marked handled, or the mark taken back, from its row, by anyone who may write vendor notes
 * (`MarketAction.WriteVendorNotes`); everyone else, and every role on an archived market, reads the
 * list with no control. A vendor's name opens their drawer, as it does on Vendors, and a note
 * written there is read here again.
 *
 * The notes are one keyed read (`useVendorNotes`), and a mark is followed by a read again, never a
 * patch, as every market write is. The rows wait for the vendors' names as well as the notes, so
 * the list never re-sorts under the reader once it is drawn.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';
import { getApiErrorMessage } from '@/utils/api';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { useOpenMarket } from '@/utils/openMarket';
import { requestsOf, requestsShown, type MarketRequest } from '@/utils/requestsPage';
import { withoutQueryKey } from '@/utils/routeQuery';
import { signedInEmail } from '@/utils/signedIn';
import { getFormattedTimestamp } from '@/utils/utils';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { vendorHeadline } from '@/utils/vendorIdentity';
import { markRequestHandled, useVendorNotes } from '@/utils/vendorNotes';
import EmailAddress from '@/components/EmailAddress.vue';
import ListFrame from '@/components/ListFrame.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import VendorIdentity from '@/components/VendorIdentity.vue';

const route = useRoute();
const router = useRouter();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

/** Whether someone is signed in: asked again on each market, and by Try again. */
const signedIn = ref(!!signedInEmail());
watch(marketId, () => (signedIn.value = !!signedInEmail()), { flush: 'sync' });
/** The market read, nobody's while nobody is signed in. */
const readId = computed(() => (signedIn.value ? marketId.value : ''));

/** The vendors' names and the drawer's data, and the notes that hold the requests: keyed reads. */
const details = useVendorDetails(readId, market, { lazy: false });
const names = computed(() => details.vendorNames.value);
const drawer = useVendorDrawer();
const vendorNotes = useVendorNotes(readId);

const canMark = computed(() => mayTake(market.value, MarketAction.WriteVendorNotes));

const failed = computed(() => vendorNotes.phase.value === 'failed');
const keptStale = computed(() => vendorNotes.phase.value === 'refresh_failed');
/** Whether the notes and the names have both answered, or the names failed: the list waits for both. */
const listRead = computed(
  () =>
    (vendorNotes.phase.value === 'ready' ||
      vendorNotes.phase.value === 'refreshing' ||
      keptStale.value) &&
    (details.loaded.value || !!details.loadError.value),
);

const all = computed(() => requestsOf(vendorNotes.notes.value, names.value));
const total = computed(() => all.value.outstanding.length + all.value.handled.length);

const search = computed(() => String(route.query.search ?? ''));
const narrowed = computed(() => !!search.value.trim());
const shown = computed(() => ({
  outstanding: requestsShown(
    all.value.outstanding,
    search.value,
    names.value,
    details.legalNames.value,
  ),
  handled: requestsShown(all.value.handled, search.value, names.value, details.legalNames.value),
}));
/** The two sections, in the order they read. */
const sections = computed(() => [
  {
    id: 'outstanding' as const,
    title: 'Still to handle',
    rows: shown.value.outstanding,
  },
  { id: 'handled' as const, title: 'Handled', rows: shown.value.handled },
]);
const shownCount = computed(() => shown.value.outstanding.length + shown.value.handled.length);

function replaceQuery(query: LocationQuery): void {
  void router.replace({ query });
}
function setSearch(value: string): void {
  replaceQuery(value ? { ...route.query, search: value } : withoutQueryKey(route.query, 'search'));
}

/** The frame's Try again: a sign-in found since reads the market, else the notes and the names. */
function readAgain(): void {
  const wasSignedIn = signedIn.value;
  signedIn.value = !!signedInEmail();
  if (signedIn.value !== wasSignedIn) return;
  void vendorNotes.load();
  void details.load();
}

/** The vendor whose request is being written, and what the last write said if it failed. */
const writing = ref<string | null>(null);
const writeError = ref<{ email: string; message: string } | null>(null);
const headings = ref<Record<'outstanding' | 'handled', HTMLElement | null>>({
  outstanding: null,
  handled: null,
});

async function mark(request: MarketRequest, handled: boolean): Promise<void> {
  if (writing.value) return;
  writing.value = request.email;
  writeError.value = null;
  try {
    await markRequestHandled(marketId.value, request.email, handled);
    await vendorNotes.load();
    // The row moves to the other section, taking the button that was pressed with it: the focus
    // goes to the row where it landed, else to its section's heading when it is past the first page.
    await nextTick();
    const row = document.querySelector<HTMLElement>(
      `[data-testid="market-requests-row"][data-email="${CSS.escape(request.email)}"]`,
    );
    (row ?? headings.value[handled ? 'handled' : 'outstanding'])?.focus();
  } catch (err) {
    writeError.value = {
      email: request.email,
      message: getApiErrorMessage(err, 'That did not save. Try again.'),
    };
  } finally {
    writing.value = null;
  }
}

const nobodyShown = computed(() => `No request matches "${search.value.trim()}".`);
</script>

<template>
  <div class="requests-view">
    <MarketFrame :market="market" @retry="readAgain">
      <template #pinned>
        <div v-if="market && total" class="requests-toolbar">
          <label class="requests-search-label" for="requests-search">Search requests</label>
          <input
            id="requests-search"
            :value="search"
            type="search"
            placeholder="Filter by vendor, request or note…"
            autocomplete="off"
            class="requests-search"
            data-testid="market-requests-search"
            @input="setSearch(($event.target as HTMLInputElement).value)"
          />
          <div class="requests-summary" data-testid="market-requests-summary">
            <template v-if="narrowed">
              <span class="requests-summary-strong">{{ shownCount }}</span>
              of
              <span class="requests-summary-strong">{{ total }}</span>
              requests shown
            </template>
            <template v-else>
              <span class="requests-summary-strong">{{ total }}</span>
              {{ total === 1 ? 'request' : 'requests' }},
              <span class="requests-summary-strong">{{ all.outstanding.length }}</span>
              still to handle
            </template>
          </div>
        </div>
      </template>

      <div class="requests-body" data-testid="market-requests">
        <ReadFailed
          v-if="failed"
          name="market-requests"
          :message="vendorNotes.sentence.value"
          @retry="vendorNotes.load()"
        />
        <ReadFailed
          v-else-if="keptStale"
          name="market-requests-stale"
          message="The requests could not be read again. They are shown as last read."
          @retry="vendorNotes.load()"
        />
        <p v-if="!failed && !listRead" class="requests-note" data-testid="market-requests-loading">
          Loading requests…
        </p>

        <template v-else-if="listRead">
          <p v-if="!total" class="note" data-testid="market-requests-empty">
            No vendor has asked for anything yet. A vendor's answer to "Anything else you need from
            us?" appears here, with who handled it.
          </p>

          <p
            v-else-if="narrowed && !shownCount"
            class="requests-note"
            data-testid="market-requests-none-shown"
          >
            {{ nobodyShown }}
          </p>

          <template v-else>
            <section
              v-for="section in sections"
              :key="section.id"
              class="requests-section"
              :class="`requests-section--${section.id}`"
              :aria-labelledby="`requests-${section.id}-title`"
              :data-testid="`market-requests-section-${section.id}`"
            >
              <h2
                :id="`requests-${section.id}-title`"
                :ref="(el) => (headings[section.id] = el as HTMLElement | null)"
                tabindex="-1"
                class="requests-title"
                :data-testid="`market-requests-title-${section.id}`"
              >
                {{ section.title }}
                <span
                  class="chip"
                  :class="
                    section.id === 'outstanding' && section.rows.length
                      ? 'chip--attention'
                      : 'chip--neutral'
                  "
                  >{{ section.rows.length }}</span
                >
              </h2>

              <p
                v-if="!section.rows.length"
                class="requests-note"
                :data-testid="`market-requests-none-${section.id}`"
              >
                {{
                  narrowed
                    ? 'None of these match.'
                    : section.id === 'outstanding'
                      ? 'Every request is handled.'
                      : 'None handled yet.'
                }}
              </p>

              <ListFrame
                v-else
                :items="section.rows"
                :filter-key="search.trim()"
                :item-key="(request) => request.email"
                :noun="{ one: 'request', many: 'requests' }"
                :testid="`market-requests-${section.id}-list`"
              >
                <template #rows="{ rows }">
                  <ul class="requests-list">
                    <li
                      v-for="request in rows"
                      :key="request.email"
                      data-list-row
                      tabindex="-1"
                      class="requests-row"
                      :class="{
                        'requests-row--open': request.email === drawer.email.value,
                        'requests-row--handled': !!request.handledAt,
                      }"
                      :data-email="request.email"
                      data-testid="market-requests-row"
                    >
                      <div class="requests-who">
                        <button
                          type="button"
                          class="requests-vendor"
                          data-testid="market-requests-vendor"
                          @click="drawer.open(request.email)"
                        >
                          <VendorIdentity :email="request.email" :names="names" />
                        </button>
                      </div>

                      <div class="requests-what">
                        <p class="requests-text" data-testid="market-requests-text">
                          {{ request.request }}
                        </p>
                        <p
                          v-if="request.note"
                          class="note requests-yours"
                          data-testid="market-requests-note"
                        >
                          <span class="requests-yours-label">Your note</span>
                          <span class="requests-yours-text">{{ request.note }}</span>
                          <span v-if="request.noteEditedBy" class="requests-meta">
                            <EmailAddress :words="request.noteEditedBy" />,
                            {{ getFormattedTimestamp(request.noteEditedAt) }}
                          </span>
                        </p>
                      </div>

                      <div class="requests-state">
                        <template v-if="request.handledAt">
                          <span class="chip chip--positive" data-testid="market-requests-handled"
                            >Handled</span
                          >
                          <span class="requests-meta" data-testid="market-requests-handled-by">
                            <template v-if="request.handledBy"
                              >by <EmailAddress :words="request.handledBy" />,
                            </template>
                            {{ getFormattedTimestamp(request.handledAt) }}
                          </span>
                          <button
                            v-if="canMark"
                            type="button"
                            class="btn btn--secondary btn--compact"
                            :disabled="!!writing"
                            data-testid="market-requests-take-back"
                            @click="mark(request, false)"
                          >
                            Take back<span class="visually-hidden">
                              the mark on {{ vendorHeadline(request.email, names) }}'s request</span
                            >
                          </button>
                        </template>
                        <button
                          v-else-if="canMark"
                          type="button"
                          class="btn btn--primary btn--compact"
                          :disabled="!!writing"
                          data-testid="market-requests-mark-handled"
                          @click="mark(request, true)"
                        >
                          Mark handled<span class="visually-hidden">
                            : {{ vendorHeadline(request.email, names) }}'s request</span
                          >
                        </button>
                        <p
                          v-if="writeError?.email === request.email"
                          class="requests-error"
                          role="alert"
                          data-testid="market-requests-error"
                        >
                          {{ writeError.message }}
                        </p>
                      </div>
                    </li>
                  </ul>
                </template>
              </ListFrame>
            </section>
          </template>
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
      @notes-changed="vendorNotes.load()"
    />
  </div>
</template>

<style scoped>
.requests-view {
  width: 100%;
}

.requests-toolbar {
  background-color: white;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.requests-search-label {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.requests-search {
  flex: 1 1 16rem;
  min-width: 0;
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.requests-summary {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.requests-summary-strong {
  font-family: 'Merge One', sans-serif;
  color: var(--mm-green);
  margin: 0 var(--space-hairline);
}

.requests-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: var(--space-6);
  color: var(--mm-black);
}

.requests-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.requests-title {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: 0;
  font-family: 'Merge One', sans-serif;
  font-size: var(--text-lg);
  font-weight: 400;
}

.requests-note {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.requests-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

/*
 * One request a row: who asked, what they asked and what is known of it, and where it stands. The
 * vendor and the state are as wide as their content, the request takes the room that is left, so
 * the words that matter are the widest thing on the row. What is handled sits on the paper tone,
 * a step back from what is still to do.
 */
.requests-row {
  display: grid;
  grid-template-columns: minmax(12rem, 16rem) minmax(0, 1fr) minmax(10rem, max-content);
  gap: var(--space-2) var(--space-6);
  align-items: start;
  padding: var(--space-4) var(--space-3);
  border-top: 1px solid var(--mm-border);
}

.requests-row:last-child {
  border-bottom: 1px solid var(--mm-border);
}

.requests-row--handled {
  background: var(--mm-paper);
}

.requests-row--open {
  background: var(--mm-chip-positive);
}

.requests-row--open :deep(.vendor-identity-email) {
  color: var(--mm-text-muted-on-beige);
}

.requests-vendor {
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

.requests-what {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.requests-text {
  margin: 0;
  font-size: var(--text-md);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.requests-row--handled .requests-text {
  font-size: var(--text-sm);
}

.requests-yours {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  padding-block: var(--space-1);
}

.requests-yours-label,
.requests-meta {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.requests-row--open .requests-yours-label,
.requests-row--open .requests-meta {
  color: var(--mm-text-muted-on-beige);
}

.requests-yours-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.requests-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  min-width: 0;
}

.requests-meta {
  overflow-wrap: anywhere;
}

.requests-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

/* A phone (T874): a request is handled at the door, so the page fits the phone it is read on
   (`meta.fitsAPhone`). The row stacks: the vendor, their words, then where it stands, with the
   button at the thumb's reach under them. */
@media (width <= 640px) {
  .requests-toolbar {
    padding-inline: var(--space-4);
  }

  .requests-search {
    flex-basis: 100%;
  }

  .requests-body {
    padding: var(--space-4);
  }

  .requests-row {
    grid-template-columns: minmax(0, 1fr);
    padding-inline: var(--space-2);
  }
}
</style>
