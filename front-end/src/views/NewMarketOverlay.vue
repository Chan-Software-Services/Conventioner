<script setup lang="ts">
import ElementOrgSelect from '@/components/elements/ElementOrgSelect.vue';
import { marketPath } from '@/utils/market';
import AppDialog from '@/components/AppDialog.vue';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { IntakeMode, type Market } from '@/assets/types/datatypes.ts';
import { api } from '@/utils/api';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

type NewMarket = Pick<Market, 'name' | 'creationDate' | 'organizationId' | 'intakeMode'>;

const props = defineProps<{
  newOpen: boolean;
}>();

const emit = defineEmits<{
  newClose: [];
}>();

const router = useRouter();
const marketName = ref('');
const selectedOrgId = ref('');
const submission = useDialogSubmit({
  opening: () => props.newOpen,
  failure: 'The market was not created.',
  says: 'self',
});
const { sentence } = submission;

const path = ref<IntakeMode | ''>('');
const PATHS: Array<{ value: IntakeMode; label: string; help: string }> = [
  {
    value: IntakeMode.Form,
    label: "On this market's own page",
    help: 'Plan the market and write its application form here; vendors apply on its page.',
  },
  {
    value: IntakeMode.Csv,
    label: 'On my own Google Form',
    help: "You import its responses. Upload them now, and we'll set up the plan and the form from them.",
  },
];

watch(selectedOrgId, () => submission.edit());

const cannotCreate = computed(
  () => !selectedOrgId.value || !marketName.value.trim() || !path.value,
);

const handleSubmit = async () => {
  if (cannotCreate.value) return;
  const newMarket: NewMarket = {
    name: marketName.value,
    creationDate: new Date().toISOString(),
    organizationId: selectedOrgId.value,
    intakeMode: path.value as IntakeMode,
  };
  await submission.submit(() => api.post('/markets', newMarket), {
    done: (created) => {
      const page = newMarket.intakeMode === IntakeMode.Csv ? 'start-from-csv' : 'setup';
      void router.push(marketPath(created.data.market_id, page));
    },
  });
};
</script>

<template>
  <AppDialog
    :open="props.newOpen"
    title="Create new market"
    testid="new-market"
    confirm-label="Create market"
    :confirm-disabled="cannotCreate"
    :submission="submission"
    @close="emit('newClose')"
    @submit="handleSubmit"
  >
    <div class="dialog-field">
      <span id="new-market-org-label" class="field-label">Organization</span>
      <ElementOrgSelect labelledby="new-market-org-label" v-model="selectedOrgId" />
    </div>

    <div class="dialog-field">
      <label class="field-label" for="new-market-name">Market name</label>
      <input
        id="new-market-name"
        v-model="marketName"
        type="text"
        class="field"
        maxlength="100"
        placeholder="Winter Market 2026"
        data-testid="new-market-name-input"
      />
      <p v-if="sentence" class="error-message" data-testid="new-market-error">
        {{ sentence }}
      </p>
    </div>

    <fieldset class="dialog-field starts">
      <legend class="field-label">How will vendors apply?</legend>
      <label
        v-for="choice in PATHS"
        :key="choice.value"
        class="choice-card"
        :class="{ chosen: path === choice.value }"
        :data-testid="`new-market-path-${choice.value}`"
      >
        <input v-model="path" type="radio" name="new-market-path" :value="choice.value" />
        <span class="choice-card-text">
          <span class="choice-card-label">{{ choice.label }}</span>
          <span class="choice-card-help">{{ choice.help }}</span>
        </span>
      </label>
    </fieldset>
  </AppDialog>
</template>

<style scoped>
.dialog-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.starts {
  margin: 0;
  padding: 0;
  border: none;
  gap: var(--space-2);
}

.starts legend {
  padding: 0;
}

.error-message {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>
