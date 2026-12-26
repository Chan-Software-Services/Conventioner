<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Market } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import ReviewerPicker from '@/components/market/ReviewerPicker.vue';
import { resolutionPath } from '@/utils/market';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { rejectingRules } from '@/utils/rejectionRules';
import { leadingLabels } from '@/utils/reviewHighlights';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import {
  chooseReviewers,
  reviewerAddresses,
  unableReviewers,
  sameTeam,
  teamToChange,
  unansweredWrite,
} from '@/utils/reviewTeam';

const props = defineProps<{
  open: boolean;
  market: Market | null;
  moving?: boolean;
}>();
const emit = defineEmits<{ close: []; chosen: [wrote: boolean] }>();

const ticked = ref<string[]>([]);

const leads = computed(() => {
  const labels = props.market ? leadingLabels(props.market) : [];
  if (labels.length) return `What a reviewer reads first: ${labels.join(' · ')}`;
  return props.market?.nothingLeadsTheCard
    ? 'Nothing leads the card'
    : 'What a reviewer reads first: not decided yet';
});

const rejections = computed(() => {
  const count = rejectingRules(
    props.market?.rejectionRules ?? [],
    props.market?.rejectionQuestions ?? [],
  ).length;
  if (count) return `Automatic rejections: ${count} ${count === 1 ? 'rule' : 'rules'}`;
  return props.market?.noAutomaticRejections
    ? 'Automatic rejections: None'
    : 'Automatic rejections: not decided yet';
});

const changeTo = computed(() =>
  props.market && mayTake(props.market, MarketAction.ChangeForm)
    ? resolutionPath(props.market.id, 'form?step=review')
    : null,
);
const submission = useDialogSubmit({
  opening: () => props.open,
  failure: 'Could not save the reviewers.',
});
const { sending: saving } = submission;

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    ticked.value = teamToChange(props.market);
  },
  { immediate: true },
);

async function confirm() {
  const market = props.market;
  if (!market || props.moving) return;
  await submission.submit(
    async () => {
      await unansweredWrite(market.id)?.answer;
      const wrote = !sameTeam(ticked.value, teamToChange(market));
      if (wrote) await chooseReviewers(market.id, ticked.value);
      return wrote;
    },
    { done: (wrote) => emit('chosen', wrote) },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Open applications"
    testid="open-applications"
    scroll="body"
    :confirm-label="saving ? 'Saving…' : 'Open applications'"
    :confirm-disabled="moving"
    :submission="submission"
    anchored
    @close="emit('close')"
    @submit="confirm"
  >
    <ReviewerPicker
      v-model="ticked"
      :candidates="market?.reviewerCandidates ?? []"
      :current="reviewerAddresses(market)"
      :unable="unableReviewers(market)"
      :disabled="saving || moving"
    />
    <section class="review-setup" aria-labelledby="open-applications-review-setup">
      <div class="review-setup-head">
        <h3 id="open-applications-review-setup" class="field-label">Review setup</h3>
        <RouterLink
          v-if="changeTo"
          :to="changeTo"
          class="link-alone"
          data-testid="open-applications-change-review-setup"
          :style="{ visibility: saving ? 'hidden' : undefined }"
          @click="emit('close')"
          >Change<span class="visually-hidden"> the review setup</span></RouterLink
        >
      </div>
      <p class="review-setup-line" data-testid="open-applications-leads">{{ leads }}</p>
      <p class="review-setup-line" data-testid="open-applications-rejections">{{ rejections }}</p>
    </section>
  </AppDialog>
</template>

<style scoped>
.review-setup {
  margin-top: var(--space-4);
}

.review-setup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.review-setup-head h3 {
  margin: 0;
}

.review-setup-line {
  margin: var(--space-1) 0 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}
</style>
