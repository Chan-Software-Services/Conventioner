<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import NameList from '@/components/NameList.vue';
import ReviewerName from '@/components/market/ReviewerName.vue';
import ReviewerPicker from '@/components/market/ReviewerPicker.vue';
import { MarketAction, mayTake } from '@/utils/marketActions';
import {
  NONE_CHOSEN,
  RESHUFFLE,
  chooseReviewers,
  reviewerAddresses,
  unableReviewers,
  teamToChange,
  unansweredWrite,
} from '@/utils/reviewTeam';
import { useMarketStore } from '@/stores/market';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const NAMED = 3;
const REVIEWER = { one: 'reviewer', many: 'reviewers' };

const props = defineProps<{ market: Market | null }>();
const emit = defineEmits<{ saved: [] }>();

const shown = computed(
  () =>
    !!props.market &&
    props.market.phase !== MarketPhase.Archived &&
    !props.market.verdictsSettledReason,
);
const reviewers = computed(() => {
  const team = props.market?.reviewTeam?.reviewers ?? [];
  return [...team.filter(({ able }) => !able), ...team.filter(({ able }) => able)];
});
const addresses = computed(() => reviewers.value.map(({ email }) => email));
const unable = computed(() => unableReviewers(props.market));
const unableFolded = computed(() => Math.max(unable.value.length - NAMED, 0));
const chooses = computed(() => mayTake(props.market, MarketAction.ChooseReviewers));
const action = computed(() => (reviewers.value.length ? 'Change reviewers' : 'Choose reviewers'));

const changeButton = ref<HTMLButtonElement | null>(null);
const open = ref(false);
const listOpen = ref(false);
const ticked = ref<string[]>([]);
const submission = useDialogSubmit({
  opening: () => open.value,
  failure: 'Could not save the reviewers.',
});
const { sending: saving } = submission;

function start() {
  ticked.value = teamToChange(props.market);
  open.value = true;
}

function showAll() {
  if (chooses.value) start();
  else listOpen.value = true;
}

let noOpener = false;

async function closeDialog() {
  open.value = false;
  await nextTick();
  if ((noOpener || reviewers.value.length <= NAMED) && document.activeElement === document.body) {
    changeButton.value?.focus();
  }
  noOpener = false;
}

async function holdUntilAnswered(write: () => Promise<number>) {
  await submission.submit(
    async () => {
      await write();
      await useMarketStore().refresh();
    },
    {
      done: async () => {
        emit('saved');
        await closeDialog();
      },
    },
  );
}

async function save() {
  const market = props.market;
  if (!market) return;
  await holdUntilAnswered(() => chooseReviewers(market.id, ticked.value));
}

watch(
  () => props.market?.id,
  (id) => {
    const left = id ? unansweredWrite(id) : undefined;
    if (!left || saving.value) return;
    ticked.value = [...left.team];
    open.value = true;
    noOpener = true;
    void holdUntilAnswered(() => left.answer);
  },
  { immediate: true },
);
</script>

<template>
  <section v-if="shown" class="reviewers" aria-labelledby="reviewers-title" data-testid="reviewers">
    <div class="reviewers-head">
      <h2 id="reviewers-title" class="field-label reviewers-title">Reviewers</h2>
      <button
        v-if="chooses"
        ref="changeButton"
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="reviewers-change"
        @click="start"
      >
        {{ action }}
      </button>
    </div>
    <NameList
      v-if="reviewers.length"
      :names="addresses"
      :noun="REVIEWER"
      :named="NAMED"
      testid="reviewers-line"
      @more="showAll"
    >
      <template #name="{ index }">
        <ReviewerName :reviewer="reviewers[index]!" />
      </template>
      <template v-if="unableFolded" #end>
        <span class="visually-hidden">,</span>{{ ' '
        }}<span class="chip chip--attention" data-testid="reviewers-unable-more"
          >{{ unableFolded }} more can no longer review here</span
        >
      </template>
    </NameList>
    <p v-else class="reviewers-none" data-testid="reviewers-none">{{ NONE_CHOSEN }}</p>

    <AppDialog
      :open="open"
      :title="action"
      testid="reviewers-dialog"
      scroll="body"
      :confirm-label="saving ? 'Saving…' : 'Save reviewers'"
      :submission="submission"
      anchored
      @close="closeDialog"
      @submit="save"
    >
      <p class="reviewers-reshuffle">{{ RESHUFFLE }}</p>
      <ReviewerPicker
        v-model="ticked"
        :candidates="market?.reviewerCandidates ?? []"
        :current="reviewerAddresses(market)"
        :unable="unable"
        :disabled="saving"
      />
    </AppDialog>

    <AppDialog
      :open="listOpen"
      title="Reviewers"
      testid="reviewers-all"
      size="wide"
      scroll="body"
      @close="listOpen = false"
    >
      <ul class="reviewers-all">
        <li
          v-for="reviewer in reviewers"
          :key="reviewer.email"
          class="reviewers-person"
          data-testid="reviewers-person"
        >
          <ReviewerName :reviewer="reviewer" />
        </li>
      </ul>
    </AppDialog>
  </section>
</template>

<style scoped>
.reviewers {
  margin-bottom: var(--space-4);
}

.reviewers-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  margin-bottom: var(--space-1);
}

.reviewers-title {
  margin: 0;
}

.reviewers-none {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.reviewers-all {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.reviewers-person {
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--mm-border);
}

.reviewers-person:last-child {
  border-bottom: none;
}

.reviewers-reshuffle {
  margin: 0 0 var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.4;
}
</style>
