<script setup lang="ts">
import { ref, toRef, watch } from 'vue';
import { type SetupObject } from '@/assets/types/datatypes';

const props = defineProps<{
  setupObject: SetupObject;
  readonly?: boolean;
}>();
const emit = defineEmits(['update:setupObject']);

const setupObject = toRef(props, 'setupObject');
const assignmentOptions = toRef(setupObject.value, 'assignmentOptions');

const container = ref<HTMLElement | null>(null);
const rows = ref<HTMLElement | null>(null);

const daysNote = ref('');
const proportionNote = ref('');

watch(
  () => setupObject.value.assignmentOptions,
  () => {
    emit('update:setupObject', setupObject.value);
  },
  { deep: true },
);

const handleDaysInput = (value: number) => {
  if (value < 1 || isNaN(value)) {
    assignmentOptions.value.maxAssignmentsPerVendor = null;
    return;
  }

  const MAX_DAYS = setupObject.value.marketDates.length;
  if (value > MAX_DAYS) {
    assignmentOptions.value.maxAssignmentsPerVendor = MAX_DAYS;
    daysNote.value = `Capped at ${MAX_DAYS}, the number of dates this market runs.`;
  } else {
    assignmentOptions.value.maxAssignmentsPerVendor = Math.floor(value);
    daysNote.value = '';
  }
};

const handleProportionInput = (value: number) => {
  if (value < 0 || isNaN(value)) {
    assignmentOptions.value.maxHalfTableProportionPerSection = null;
    return;
  }

  const MAX_PROPORTION = 100;
  if (value > MAX_PROPORTION) {
    assignmentOptions.value.maxHalfTableProportionPerSection = MAX_PROPORTION;
    proportionNote.value = 'Capped at 100%.';
  } else {
    assignmentOptions.value.maxHalfTableProportionPerSection = Math.floor(value);
    proportionNote.value = '';
  }
};
</script>

<template>
  <div class="container" ref="container">
    <div class="rows" ref="rows">
      <div class="row-container row">
        <div class="row-item">
          <h3 id="assignment-option-ceiling">Max assignments per vendor</h3>
          <p class="option-help">
            The most dates any one vendor can be given. Leave blank for no ceiling.
          </p>
        </div>
        <div class="row-item">
          <div class="input-container">
            <input
              type="number"
              min="1"
              :max="setupObject.marketDates.length"
              step="1"
              inputmode="numeric"
              v-model="assignmentOptions.maxAssignmentsPerVendor"
              @input="handleDaysInput(Number(($event.target as HTMLInputElement)?.value || NaN))"
              class="field"
              placeholder="No ceiling"
              aria-labelledby="assignment-option-ceiling"
              data-testid="setup-options-max-assignments-input"
              :disabled="readonly"
            />
          </div>
          <p v-if="daysNote" class="option-note" data-testid="setup-options-max-assignments-note">
            {{ daysNote }}
          </p>
        </div>
      </div>
      <div class="row-container row">
        <div class="row-item">
          <h3 id="assignment-option-halves">Max half table proportion per section (%)</h3>
          <p class="option-help">
            A table seats two vendors side by side. This is the most of a section's tables that may
            be split in half rather than given to one vendor each. Leave blank for 30%, the default.
          </p>
        </div>
        <div class="row-item">
          <div class="input-container">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              inputmode="numeric"
              v-model="assignmentOptions.maxHalfTableProportionPerSection"
              placeholder="30% (default)"
              @blur="
                handleProportionInput(Number(($event.target as HTMLInputElement)?.value || NaN))
              "
              class="field"
              aria-labelledby="assignment-option-halves"
              data-testid="setup-options-max-proportion-input"
              :disabled="readonly"
            />
          </div>
          <p
            v-if="proportionNote"
            class="option-note"
            data-testid="setup-options-max-proportion-note"
          >
            {{ proportionNote }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.option-help {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin: var(--space-1) 0 0;
  text-align: left;
}

.option-note {
  font-size: var(--text-xs);
  color: var(--mm-text-yellow);
  margin: var(--space-1) 0 0;
}

.container {
  width: 100%;
  height: 100%;

  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;

  margin-top: calc(-1 * var(--space-2));
}

.rows {
  display: flex;
  flex-direction: column;
  width: 100%;

  align-items: stretch;

  gap: var(--space-2);
}

.mapping-heading {
  width: 100%;
  padding: 0 var(--space-2) var(--space-1);
  text-align: left;
}

.mapping-title {
  margin: 0;
  font-size: var(--text-md);
  color: var(--mm-black);
}

.optional-label {
  font-weight: 400;
  font-size: var(--text-xs);
  opacity: 0.85;
}

.additional-options-heading {
  margin-top: var(--space-3);
  padding-top: var(--space-2);
}

.row {
  display: grid;
  grid-template-columns: 60% 40%;
  padding-top: var(--space-1);
  padding-bottom: var(--space-1);
}

.row-item {
  display: flex;
  flex-direction: column;
  position: relative;

  padding-left: var(--space-2);
  padding-right: var(--space-2);
  justify-content: center;
  align-items: flex-start;
  gap: var(--space-hairline);

  border-right: 1px solid var(--mm-border);
}

.row-item h3 {
  margin: 0;
  text-align: left;
}

.row-item:last-of-type {
  border: none;
}

.enum-item {
  cursor: pointer;
}

.input-container {
  width: 80%;
  flex: 0 0 auto;
}

input::-webkit-outer-spin-button,
input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

input[type='number'] {
  -moz-appearance: textfield;
}

.icon-close-round {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
  cursor: pointer;
}
</style>
