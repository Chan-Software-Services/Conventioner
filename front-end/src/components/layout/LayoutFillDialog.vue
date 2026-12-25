<script setup lang="ts">
import { computed } from 'vue';
import type { SectionObject, TableTypeObject } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import type { DialogSubmission } from '@/utils/useDialogSubmit';
import {
  MAX_FILL_TABLES,
  areaSaid,
  countOf,
  fillChoices,
  type FillArea,
  type FillChoice,
} from './layoutFill';
import { lengthMmOf, saidNoLength } from './layoutLength';

const props = defineProps<{
  open: boolean;
  sections: readonly SectionObject[];
  tableTypes: readonly TableTypeObject[];
  area: FillArea | null;
  submission: DialogSubmission;
}>();

const emit = defineEmits<{ close: []; fill: [choice: FillChoice] }>();

const sectionId = defineModel<string>('sectionId', { required: true });
const tableTypeId = defineModel<string>('tableTypeId', { required: true });
const inView = defineModel<boolean>('inView', { required: true });

const sending = computed(() => props.submission.sending.value);

const count = computed(() => countOf(fillChoices.count));
const countError = computed(() =>
  fillChoices.howMany === 'count' && count.value === null
    ? `Type a whole number of tables, 1 to ${MAX_FILL_TABLES}.`
    : '',
);
const aisleMm = computed(() => lengthMmOf(fillChoices.aisleCm));
const aisleError = computed(() => (aisleMm.value === null ? saidNoLength('aisle') : ''));
const areaText = computed(() =>
  inView.value || !props.area ? 'What is in view' : areaSaid(props.area),
);

function fill() {
  if (sending.value || countError.value || aisleMm.value === null) return;
  emit('fill', {
    count: fillChoices.howMany === 'fit' ? null : count.value,
    direction: fillChoices.direction,
    aisleMm: aisleMm.value,
  });
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Fill an area"
    testid="layout-fill"
    :confirm-label="sending ? 'Placing…' : 'Fill'"
    :confirm-disabled="!!countError || !!aisleError"
    :submission="submission"
    @close="emit('close')"
    @submit="fill"
  >
    <div class="fill-fields">
      <p class="fill-area" data-testid="layout-fill-area-text">Area: {{ areaText }}</p>
      <label class="fill-field">
        <span class="field-label">Section</span>
        <select
          v-model="sectionId"
          class="field field--select"
          :disabled="sending"
          data-testid="layout-fill-section"
        >
          <option v-for="section in sections" :key="section.id" :value="section.id">
            {{ section.name || 'Unnamed section' }}
          </option>
          <option value="">No section</option>
        </select>
      </label>
      <label class="fill-field">
        <span class="field-label">Table type</span>
        <select
          v-model="tableTypeId"
          class="field field--select"
          :disabled="sending"
          data-testid="layout-fill-type"
        >
          <option v-for="type in tableTypes" :key="type.id" :value="type.id">
            {{ type.name }}
          </option>
        </select>
      </label>
      <fieldset class="fill-field" :disabled="sending">
        <legend class="field-label">How many</legend>
        <div class="fill-how-many">
          <label class="fill-choice">
            <input
              v-model="fillChoices.howMany"
              type="radio"
              name="layout-fill-how-many"
              value="count"
              data-testid="layout-fill-count-choice"
            />
            <span>This many</span>
          </label>
          <input
            v-model="fillChoices.count"
            class="field fill-count"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            aria-label="Number of tables"
            :disabled="sending || fillChoices.howMany !== 'count'"
            :aria-invalid="!!countError"
            :aria-describedby="countError ? 'layout-fill-count-error' : undefined"
            data-testid="layout-fill-count"
          />
          <label class="fill-choice">
            <input
              v-model="fillChoices.howMany"
              type="radio"
              name="layout-fill-how-many"
              value="fit"
              data-testid="layout-fill-fit-choice"
            />
            <span>As many as fit</span>
          </label>
        </div>
        <span
          v-if="countError"
          id="layout-fill-count-error"
          class="fill-error"
          role="alert"
          data-testid="layout-fill-count-error"
          >{{ countError }}</span
        >
      </fieldset>
      <div class="fill-pair">
        <label class="fill-field">
          <span class="field-label">Direction</span>
          <select
            v-model="fillChoices.direction"
            class="field field--select"
            :disabled="sending"
            data-testid="layout-fill-direction"
          >
            <option value="across">Rows across</option>
            <option value="down">Rows down</option>
          </select>
        </label>
        <label class="fill-field">
          <span class="field-label">Aisle (cm)</span>
          <input
            v-model="fillChoices.aisleCm"
            class="field"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :disabled="sending"
            :aria-invalid="!!aisleError"
            :aria-describedby="aisleError ? 'layout-fill-aisle-error' : undefined"
            data-testid="layout-fill-aisle"
          />
          <span
            v-if="aisleError"
            id="layout-fill-aisle-error"
            class="fill-error"
            role="alert"
            data-testid="layout-fill-aisle-error"
            >{{ aisleError }}</span
          >
        </label>
      </div>
      <label class="fill-choice">
        <input
          v-model="inView"
          type="checkbox"
          :disabled="sending || !area"
          data-testid="layout-fill-in-view"
        />
        <span>Fill what is in view</span>
      </label>
    </div>
  </AppDialog>
</template>

<style scoped>
.fill-fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.fill-area {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.fill-field {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: none;
  padding: 0;
  margin: 0;
}

.fill-field legend {
  padding: 0;
}

.fill-how-many {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}

.fill-choice {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.fill-count {
  width: 5rem;
  margin-right: var(--space-3);
}

.fill-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
}

.fill-error {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>
