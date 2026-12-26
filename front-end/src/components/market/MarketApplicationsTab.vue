<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import ApplicationsAll from '@/components/application/ApplicationsAll.vue';
import PublishResults from '@/components/application/PublishResults.vue';
import type { ReviewViewTools } from '@/components/application/reviewViewTools';
import ReviewersPanel from '@/components/market/ReviewersPanel.vue';
import ListFreshness from '@/components/ListFreshness.vue';
import PinnedTools from '@/components/PinnedTools.vue';
import SegmentedControl from '@/components/SegmentedControl.vue';
import ToolRow from '@/components/ToolRow.vue';
import { withoutQueryKey } from '@/utils/routeQuery';
import { IntakeMode, MarketPhase, type Market } from '@/assets/types/datatypes';
import { intakeModeOf } from '@/utils/marketGuide';
import { reviewView, type ReviewView } from '@/utils/reviewQueue';

const props = defineProps<{
  market: Market | null;
  visible: boolean;
}>();

const router = useRouter();
const route = useRoute();

const namedApplication = computed(() => String(route.query.application ?? ''));

const view = computed(() => reviewView(route.query));
const VIEWS = [
  { id: 'all', label: 'All' },
  { id: 'one', label: 'One by one' },
] as const;
function showView(next: ReviewView) {
  const query = withoutQueryKey(withoutQueryKey(route.query, 'view'), 'application');
  void router.replace({ query: next === 'one' ? { ...route.query, view: 'one' } : query });
}

const dealt = ref(0);

const tools = ref<ReviewViewTools | null>(null);

const csvMarket = computed(() => intakeModeOf(props.market) === IntakeMode.Csv);

const condition = computed(() => {
  switch (props.market?.phase) {
    case MarketPhase.Applications:
      return csvMarket.value
        ? ''
        : props.market?.applicationsStopped
          ? 'This market is not taking applications. No new ones will arrive.'
          : 'This market is open for applications. New ones keep arriving here.';
    default:
      return '';
  }
});
</script>

<template>
  <PinnedTools testid="applications-tools">
    <template #tools>
      <ToolRow testid="applications-toolbar">
        <SegmentedControl
          :options="VIEWS"
          :modelValue="view"
          label="How do you want to review?"
          describedBy="review-views-hint"
          testid="applications-view"
          @update:modelValue="showView($event as ReviewView)"
        />
        <p id="review-views-hint" class="visually-hidden">
          All lists every application, to filter and decide several at once. One by one shows one
          application at a time, with every answer.
        </p>
        <PublishResults :market="market" />
        <template #end>
          <ListFreshness
            v-if="tools?.freshness.ready"
            class="applications-freshness"
            testid="applications"
            :readAt="tools.freshness.readAt"
            :refreshing="tools.freshness.refreshing"
            :failed="tools.freshness.failed"
            @refresh="tools.refresh()"
          />
          <button
            v-if="view === 'all' && tools?.mayExport"
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="applications-all-export-button"
            @click="tools.openExport?.()"
          >
            Export
          </button>
        </template>
      </ToolRow>
    </template>
    <div class="applications-body">
      <ApplicationsAll v-if="view === 'all'" ref="tools" :market="market" :dealt="dealt">
        <template #lead>
          <div class="applications-lead">
            <p
              v-if="condition"
              class="applications-condition"
              data-testid="market-setup-applications-condition"
            >
              {{ condition }}
            </p>
            <ReviewersPanel :market="market" @saved="dealt++" />
          </div>
        </template>
      </ApplicationsAll>
      <ApplicationMonitor
        v-else
        ref="tools"
        :market="market"
        :visible="visible"
        :named="namedApplication"
        :dealt="dealt"
      >
        <template #lead>
          <div class="applications-lead applications-lead--over-the-card">
            <p
              v-if="condition"
              class="applications-condition"
              data-testid="market-setup-applications-condition"
            >
              {{ condition }}
            </p>
            <ReviewersPanel :market="market" @saved="dealt++" />
          </div>
        </template>
      </ApplicationMonitor>
    </div>
  </PinnedTools>
</template>

<style scoped>
.applications-body {
  padding: 0 var(--space-6) var(--space-6);
}

.applications-lead {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.applications-lead:empty {
  display: none;
}

.applications-lead--over-the-card {
  margin-block-end: var(--space-4);
}

.applications-lead > .applications-condition,
.applications-lead > .reviewers {
  margin: 0;
}

.applications-condition {
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.4;
}

@media (width <= 640px) {
  .applications-body {
    padding: 0 var(--space-4) var(--space-4);
  }

  .applications-freshness {
    display: contents;
  }

  .applications-freshness :deep(.freshness-time),
  .applications-freshness :deep(.freshness-error) {
    order: 1;
  }
}
</style>
