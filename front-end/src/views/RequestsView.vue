<script setup lang="ts">
/**
 * The Requests page (T874), the Assignment tab's fifth: every vendor's request on one list, so the
 * organizer working a market reads what vendors asked for, and marks it handled or takes the mark
 * back, without opening each vendor.
 *
 * A request is the vendor's answer to "Anything else you need from us?"; until now it was read one
 * vendor at a time, in the drawer, on the review card and on the door's roster. Here the ones
 * still outstanding come first, each with who asked, what they asked, the organizer's note on them
 * if there is one, and whether and by whom it was handled. A vendor's name opens their drawer, as on
 * Vendors. Marking is the table's "Write vendor notes" answer, so a Viewer, and every role on an
 * archived market, read the list with no control; the sentence the server refuses with says why.
 *
 * Both reads - the notes and the vendors' names - are keyed by market (T421), and a write is
 * followed by a re-read of the notes, never a patch, as every market write is.
 */
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { getApiErrorMessage } from '@/utils/api';
import { MarketAction, actionRefusal } from '@/utils/marketActions';
import { requestCounts, requestRows, type RequestRow } from '@/utils/marketRequests';
import { useOpenMarket } from '@/utils/openMarket';
import { signedInEmail } from '@/utils/signedIn';
import { getFormattedTimestamp } from '@/utils/utils';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { markRequestHandled, useVendorNotes } from '@/utils/vendorNotes';
import EmailAddress from '@/components/EmailAddress.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import VendorIdentity from '@/components/VendorIdentity.vue';

const route = useRoute();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

/** Whether someone is signed in: asked again on each market, and by Try again. */
const signedIn = ref(!!signedInEmail());
watch(marketId, () => (signedIn.value = !!signedInEmail()), { flush: 'sync' });
/** The market read, nobody's while nobody is signed in. */
const readId = computed(() => (signedIn.value ? marketId.value : ''));

const details = useVendorDetails(readId, market, { lazy: false });
const names = computed(() => details.vendorNames.value);
const drawer = useVendorDrawer();
const notes = useVendorNotes(readId);

/** The list waits for both reads, so a vendor is never drawn by address and then renamed. */
const ready = computed(
  () => notes.settled.value && (details.loaded.value || !!details.loadError.value),
);
const rows = computed(() => requestRows(notes.notes.value, names.value));
const counts = computed(() => requestCounts(rows.value));
const outstanding = computed(() => rows.value.filter((row) => !row.handled));
const handled = computed(() => rows.value.filter((row) => row.handled));

/** Why this person may not mark a request, as the server would refuse them; null where they may. */
const refusal = computed(() =>
  market.value ? actionRefusal(market.value, MarketAction.WriteVendorNotes) : null,
);
const mayMark = computed(() => !!market.value && refusal.value === null);

/** The frame's Try again: a sign-in found since reads the market, else the two reads again. */
function readAgain(): void {
  const wasSignedIn = signedIn.value;
  signedIn.value = !!signedInEmail();
  if (signedIn.value !== wasSignedIn) return;
  void notes.load();
  void details.load();
}

/** The vendor whose mark is being written, so one tap is not two. */
const busy = ref<string | null>(null);
const error = ref('');

async function mark(row: RequestRow, handledNow: boolean): Promise<void> {
  busy.value = row.email;
  error.value = '';
  try {
    await markRequestHandled(marketId.value, row.email, handledNow);
    await notes.load();
  } catch (err) {
    error.value = getApiErrorMessage(err, 'That did not save. Try again.');
  } finally {
    busy.value = null;
  }
}

/** "Handled by x@example.com, December 15, 2026 at 9:41 AM". */
function handledLine(row: RequestRow): string {
  const when = getFormattedTimestamp(row.handledAt);
  return [row.handledBy, when].filter(Boolean).join(', ');
}

const SECTIONS = computed(() => [
  { id: 'outstanding', title: 'Outstanding', rows: outstanding.value },
  { id: 'handled', title: 'Handled', rows: handled.value },
]);
</script>

<template>
  <div class="requests-view">
    <MarketFrame :market="market" @retry="readAgain">
      <div class="requests-body" data-testid="market-requests">
        <header class="requests-head">
          <div class="requests-heading">
            <h2 class="requests-title">Requests</h2>
            <p class="requests-lead">
              What vendors answered to "Anything else you need from us?", the ones still waiting
              first.
            </p>
          </div>
          <div
            v-if="ready && counts.all"
            class="requests-counts"
            data-testid="market-requests-counts"
          >
            <span class="chip chip--attention" data-testid="market-requests-count-outstanding"
              >{{ counts.outstanding }} outstanding</span
            >
            <span class="chip chip--positive" data-testid="market-requests-count-handled"
              >{{ counts.handled }} handled</span
            >
          </div>
        </header>

        <p v-if="notes.failure.value" class="requests-error" role="alert">
          {{ notes.failure.value }}
        </p>
        <p v-else-if="!ready" class="requests-note" data-testid="market-requests-loading">
          Loading requests…
        </p>

        <template v-else-if="market">
          <p
            v-if="!mayMark && counts.all"
            class="note requests-readonly"
            data-testid="market-requests-read-only"
          >
            {{ refusal }}
          </p>

          <p v-if="error" class="requests-error" role="alert" data-testid="market-requests-error">
            {{ error }}
          </p>

          <div v-if="!counts.all" class="requests-empty" data-testid="market-requests-empty">
            <p class="requests-empty-title">No vendor has asked for anything.</p>
            <p class="requests-note">
              A vendor's request is their answer to "Anything else you need from us?" on the
              application. Each one will be listed here, with a place to mark it handled.
            </p>
          </div>

          <template v-for="section in SECTIONS" :key="section.id">
            <section
              v-if="section.rows.length"
              class="requests-section"
              :aria-labelledby="`market-requests-${section.id}-title`"
              :data-testid="`market-requests-${section.id}`"
            >
              <h3 :id="`market-requests-${section.id}-title`" class="requests-section-title">
                {{ section.title }}
                <span class="requests-section-count">{{ section.rows.length }}</span>
              </h3>
              <ul class="requests-list">
                <li
                  v-for="row in section.rows"
                  :key="row.email"
                  class="requests-row"
                  :class="{ 'requests-row--handled': row.handled }"
                  :data-handled="row.handled"
                  :data-email="row.email"
                  data-testid="market-requests-row"
                >
                  <div class="requests-who">
                    <button
                      type="button"
                      class="requests-vendor"
                      :class="{ 'requests-vendor--open': row.email === drawer.email.value }"
                      data-testid="market-requests-vendor"
                      @click="drawer.open(row.email)"
                    >
                      <VendorIdentity :email="row.email" :names="names" />
                    </button>
                  </div>

                  <div class="requests-what">
                    <p class="requests-label">Request</p>
                    <p class="requests-text" data-testid="market-requests-text">
                      {{ row.request }}
                    </p>
                    <template v-if="row.note">
                      <p class="requests-label">Your note</p>
                      <p class="requests-text" data-testid="market-requests-note">
                        {{ row.note }}
                      </p>
                      <p v-if="row.noteEditedBy" class="requests-meta">
                        <EmailAddress :words="row.noteEditedBy" />,
                        {{ getFormattedTimestamp(row.noteEditedAt) }}
                      </p>
                    </template>
                  </div>

                  <div class="requests-state">
                    <span
                      class="chip"
                      :class="row.handled ? 'chip--positive' : 'chip--attention'"
                      data-testid="market-requests-status"
                      >{{ row.handled ? 'Handled' : 'Outstanding' }}</span
                    >
                    <p
                      v-if="row.handled && row.handledBy"
                      class="requests-meta"
                      data-testid="market-requests-handled-by"
                    >
                      By <EmailAddress :words="handledLine(row)" />
                    </p>
                    <template v-if="mayMark">
                      <button
                        v-if="!row.handled"
                        type="button"
                        class="btn btn--secondary btn--compact requests-action"
                        :disabled="busy === row.email"
                        data-testid="market-requests-mark-handled"
                        @click="mark(row, true)"
                      >
                        Mark handled
                      </button>
                      <button
                        v-else
                        type="button"
                        class="btn btn--secondary btn--compact requests-action"
                        :disabled="busy === row.email"
                        data-testid="market-requests-take-back"
                        @click="mark(row, false)"
                      >
                        Take back
                      </button>
                    </template>
                  </div>
                </li>
              </ul>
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
      @notes-changed="notes.load()"
    />
  </div>
</template>

<style scoped>
.requests-view {
  width: 100%;
}

.requests-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-6);
  color: var(--mm-black);
}

.requests-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3) var(--space-6);
}

.requests-heading {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.requests-title {
  margin: 0;
  font-family: 'Merge One', sans-serif;
  font-size: var(--text-lg);
  font-weight: 400;
}

.requests-lead {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.requests-counts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.requests-note {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.requests-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.requests-readonly {
  margin: 0;
}

.requests-empty {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-8) var(--space-6);
  border: 1px dashed var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-paper);
}

.requests-empty-title {
  margin: 0;
  font-family: 'Merge One', sans-serif;
  font-size: var(--text-md);
}

.requests-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.requests-section-title {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  margin: 0;
  font-family: 'Merge One', sans-serif;
  font-size: var(--text-md);
  font-weight: 400;
}

.requests-section-count {
  font-family: 'Outfit', sans-serif;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.requests-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

/* A request is one card: who asked, what they asked and where it stands, side by side at a desk. */
.requests-row {
  display: grid;
  grid-template-columns: minmax(10rem, 16rem) minmax(0, 1fr) minmax(9rem, 16rem);
  align-items: start;
  gap: var(--space-3) var(--space-6);
  padding: var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: white;
  box-shadow: var(--shadow-card);
}

/* Done, so quieter: the page is read for what still waits. */
.requests-row--handled {
  background: var(--mm-paper);
  box-shadow: none;
}

.requests-who,
.requests-what,
.requests-state {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.requests-state {
  align-items: flex-start;
  gap: var(--space-2);
}

/* The vendor's name opens their drawer; as wide as the words, so its focus border hugs them. */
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

.requests-vendor :deep(.vendor-identity-name) {
  color: var(--mm-text-link);
  font-weight: 600;
}

.requests-vendor:hover :deep(.vendor-identity-name) {
  text-decoration: underline;
}

.requests-vendor--open :deep(.vendor-identity-name) {
  text-decoration: underline;
}

.requests-label {
  margin: var(--space-2) 0 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.requests-label:first-child {
  margin-top: 0;
}

.requests-text {
  margin: 0;
  font-size: var(--text-sm);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.requests-meta {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.requests-action {
  align-self: flex-start;
}

/* A phone: one column, in the order they are read - who, what, where it stands, then the control. */
@media (width <= 640px) {
  .requests-body {
    padding: var(--space-4);
    gap: var(--space-4);
  }

  .requests-row {
    grid-template-columns: minmax(0, 1fr);
    padding: var(--space-3);
  }

  .requests-state {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
  }

  .requests-state .requests-meta {
    flex-basis: 100%;
    order: 3;
  }
}
</style>
