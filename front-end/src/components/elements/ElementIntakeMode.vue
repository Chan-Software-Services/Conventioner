<script setup lang="ts">
import { computed } from 'vue';
import { IntakeMode } from '@/assets/types/datatypes';

const props = defineProps<{
  intakeMode?: IntakeMode;
  editable: boolean;
}>();

const emit = defineEmits<{ (event: 'update:intakeMode', value: IntakeMode): void }>();

const chosen = computed(() => props.intakeMode ?? IntakeMode.Csv);

const CHOICES: Array<{ value: IntakeMode; label: string; help: string }> = [
  {
    value: IntakeMode.Csv,
    label: 'I collect applications elsewhere',
    help: 'You import a spreadsheet of the responses you already have.',
  },
  {
    value: IntakeMode.Form,
    label: 'Vendors apply on this market’s page',
    help: 'Your application form goes live at the market’s own address while applications are open.',
  },
];

function choose(value: IntakeMode) {
  if (!props.editable || value === chosen.value) return;
  emit('update:intakeMode', value);
}
</script>

<template>
  <div class="intake-mode" data-testid="setup-intake-mode">
    <label
      v-for="choice in CHOICES"
      :key="choice.value"
      class="choice-card"
      :class="{ chosen: chosen === choice.value, disabled: !editable }"
      :data-testid="`setup-intake-mode-${choice.value}`"
    >
      <input
        type="radio"
        name="intake-mode"
        :value="choice.value"
        :checked="chosen === choice.value"
        :disabled="!editable"
        @change="choose(choice.value)"
      />
      <span class="choice-card-text">
        <span class="choice-card-label">{{ choice.label }}</span>
        <span class="choice-card-help">{{ choice.help }}</span>
      </span>
    </label>

    <p v-if="!editable" class="intake-frozen" data-testid="setup-intake-mode-frozen">
      This is fixed once a market leaves draft, because changing it would strand whatever the
      previous choice produced.
    </p>
  </div>
</template>

<style scoped>
.intake-mode {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
}

.intake-frozen {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  line-height: 1.4;
}
</style>
