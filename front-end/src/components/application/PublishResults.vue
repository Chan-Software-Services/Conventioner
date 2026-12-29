<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import { publishResults } from '@/utils/applicantApi';
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { outcomeHeadline } from '@/utils/applicantOutcome';
import { useMarketStore } from '@/stores/market';
import { vendorPagePath } from '@/utils/market';
import { useCopyAddress } from '@/utils/useCopyAddress';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import AppDialog from '@/components/AppDialog.vue';

const props = defineProps<{ market: Market | null }>();

const FROM_THE_ASSIGNMENT: readonly string[] = [
  MarketPhase.Assignment,
  MarketPhase.Offers,
  MarketPhase.MarketDays,
];
const itsPhase = computed(() => FROM_THE_ASSIGNMENT.includes(props.market?.phase ?? ''));
const marketDays = computed(() => props.market?.phase === MarketPhase.MarketDays);
const publishes = computed(() => mayTake(props.market, MarketAction.PublishResults));

const publishReason = computed(
  () =>
    actionRefusal(props.market, MarketAction.PublishResults) ||
    props.market?.publishWaitsReason ||
    null,
);
const outcomes = computed(() => props.market?.publishOutcomes ?? null);
const HAS_A_TABLE = outcomeHeadline({ outcome: 'has_a_table' });
const NOT_ASSIGNED = outcomeHeadline({ outcome: 'not_assigned' });

const vendorPageUrl = computed(() =>
  props.market?.slug ? `${window.location.origin}${vendorPagePath(props.market.slug)}` : '',
);
const { copied, copy } = useCopyAddress();

const published = ref(false);
watch(
  () => props.market?.resultsPublished,
  (value) => (published.value = value ?? false),
  { immediate: true },
);
const confirming = ref(false);
const submission = useDialogSubmit({
  opening: () => (confirming.value ? props.market?.id : null),
  failure: 'The results were not published.',
});
const { sending: publishing } = submission;

async function publish() {
  const market = props.market;
  if (!market) return;
  await submission.submit(() => publishResults(market.id), {
    done: () => {
      published.value = true;
      confirming.value = false;
      void useMarketStore().refresh();
    },
  });
}
</script>

<template>
  <div v-if="market && itsPhase && publishes && !(published && marketDays)" class="publish-row">
    <button
      v-if="!published"
      class="publish-button"
      :disabled="publishing || Boolean(publishReason)"
      data-testid="applications-publish-button"
      @click="confirming = true"
    >
      {{ publishing ? 'Publishing…' : 'Publish results' }}
    </button>
    <span
      v-if="!published && publishReason"
      class="publish-hint"
      data-testid="applications-publish-hint"
      >{{ publishReason }}</span
    >
    <span v-else-if="!published" class="publish-hint" data-testid="applications-publish-hint">
      Vendors read whether they have a table on the market's vendor page. No email is sent.
    </span>
    <span v-if="published" class="publish-status" data-testid="applications-published-badge">
      <span class="publish-status-dot" aria-hidden="true"></span>
      Results published · vendors can see them
    </span>

    <Teleport to="body">
      <AppDialog
        :open="confirming"
        title="Publish results"
        testid="publish-results"
        :confirm-label="publishing ? 'Publishing…' : 'Publish results'"
        :submission="submission"
        @close="confirming = false"
        @submit="publish"
      >
        <p v-if="outcomes" class="publish-outcomes">
          {{ outcomes.haveATable }}
          {{ outcomes.haveATable === 1 ? 'vendor will read' : 'vendors will read' }}
          "{{ HAS_A_TABLE }}". {{ outcomes.notAssigned }} will read "{{ NOT_ASSIGNED }}".
        </p>
        <p class="publish-outcomes" data-testid="publish-results-telling">
          Vendors read their result on the market's vendor page. No email is sent, so share the
          page's address with them.
        </p>
        <div v-if="vendorPageUrl" class="publish-address" data-testid="publish-results-address">
          <a
            class="publish-address-url"
            :href="vendorPageUrl"
            target="_blank"
            rel="noopener"
            data-testid="publish-results-address-url"
            >{{ vendorPageUrl }}</a
          >
          <button
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="publish-results-address-copy"
            @click="copy(vendorPageUrl)"
          >
            {{ copied === vendorPageUrl ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <p class="publish-outcomes">
          Publishing cannot be undone, and tables cannot be allocated again after it: assignments
          change only by hand.
        </p>
      </AppDialog>
    </Teleport>
  </div>
</template>

<style scoped>
.publish-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.publish-status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.publish-status-dot {
  flex: none;
  width: var(--space-2);
  height: var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--mm-green);
}

.publish-button {
  --focus-border: var(--brand-focus);
  min-height: var(--target-min);
  background: var(--brand-fill);
  color: var(--brand-ink);
  border: 1px solid var(--brand-edge);
  border-radius: var(--radius-control);
  /* stylelint-disable-next-line declaration-property-value-allowed-list -- a border's width, not spacing: no token says 1px, and --space-hairline is 2px */
  padding: calc(var(--space-2) - 1px) var(--space-4);
  cursor: pointer;
  font-family: var(--font-display);
  font-size: var(--text-sm);
}

.publish-button:hover:not(:disabled) {
  background: var(--brand-fill-hover);
}

.publish-button:active:not(:disabled) {
  background: var(--brand-fill-pressed);
}

.publish-button:disabled {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  border-color: var(--mm-border);
  cursor: not-allowed;
}

.publish-hint {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  max-width: 60ch;
}

.publish-outcomes {
  margin: 0 0 var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.publish-address {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.publish-address-url {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--mm-text-link);
  font-size: var(--text-sm);
}
</style>
