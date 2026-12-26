<script setup lang="ts">
import { computed } from 'vue';
import ElementSettingContainer from '@/components/elements/ElementSettingContainer.vue';
import ElementMarketDates from '@/components/elements/ElementMarketDates.vue';
import ElementTierSetup from '@/components/elements/ElementTierSetup.vue';
import ElementLocationSetup from '@/components/elements/ElementLocationSetup.vue';
import ElementSectionSetup from '@/components/elements/ElementSectionSetup.vue';
import ElementIntakeMode from '@/components/elements/ElementIntakeMode.vue';
import ElementPricing from '@/components/elements/ElementPricing.vue';
import { essentialOptionsFromSetup } from '@/utils/essentialFields';
import { planGateReason } from '@/utils/planGate';
import { layoutPath } from '@/utils/market';
import { IntakeMode } from '@/assets/types/datatypes';
import type { RejectionQuestion, SetupObject } from '@/assets/types/datatypes';

const props = defineProps<{
  marketId: string;
  setupObject: SetupObject;
  intakeMode: IntakeMode | undefined;
  intakeEditable: boolean;
  csvStartRefusal: string | null;
  readOnly: boolean;
  setupLockReason: string | null;
  formQuestions: number;
  formLockReason: string | null;
  choiceQuestions: RejectionQuestion[];
}>();

const startFromCsvHelp = computed(() =>
  (props.intakeMode ?? IntakeMode.Csv) === IntakeMode.Form
    ? "Drafts this market's dates, tiers and questions from a past Google Form's responses. " +
      "It imports no one: vendors apply on the market's page once applications open."
    : "Drafts this market's dates, tiers and questions from your Google Form's responses. " +
      'It imports no one yet: once the market is ready, import the responses with Import responses, ' +
      "the next step at the top of the market's pages.",
);

const emit = defineEmits<{
  (event: 'update:setupObject', value: SetupObject): void;
  (event: 'update:intakeMode', value: IntakeMode): void;
  (event: 'held', value: boolean): void;
  (event: 'openLayout', locationId: string): void;
  (event: 'openForm'): void;
  (event: 'startFromCsv'): void;
}>();

const formGateReason = computed(() => planGateReason(essentialOptionsFromSetup(props.setupObject)));

const locked = computed(() => props.readOnly || Boolean(props.setupLockReason));

const layoutEntries = computed(() =>
  props.setupObject.locations
    .filter((location) => location.id && location.name.trim() !== '')
    .map((location) => {
      const layout = (props.setupObject.floorplans ?? []).find(
        (floorplan) => floorplan.locationId === location.id,
      );
      return {
        id: location.id as string,
        name: location.name,
        tables: layout ? layout.tables.length : null,
      };
    })
    .filter((entry) => entry.tables !== null || !props.readOnly),
);

function layoutLabel(entry: { name: string; tables: number | null }): string {
  if (entry.tables === null) return `Lay out ${entry.name}`;
  return `Open ${entry.name}'s layout · ${entry.tables} ${entry.tables === 1 ? 'table' : 'tables'}`;
}

const setupObject = computed(() => props.setupObject);
const intakeEditable = computed(() => props.intakeEditable);
</script>

<template>
  <fieldset class="plan-body card-grid" :disabled="locked">
    <p v-if="setupLockReason" class="note card-grid__wide" data-testid="plan-setup-settled">
      {{ setupLockReason }}
    </p>
    <ElementSettingContainer class="card-grid__wide" data-testid="plan-card-dates">
      <template #setting-title>
        <h2>Market dates</h2>
      </template>
      <template #setting-content>
        <ElementMarketDates
          :setupObject="setupObject"
          @update:setupObject="(value) => emit('update:setupObject', value)"
        />
      </template>
    </ElementSettingContainer>

    <ElementSettingContainer data-testid="plan-card-tiers">
      <template #setting-title>
        <h2>Tier setup</h2>
      </template>
      <template #setting-content>
        <ElementTierSetup
          :setupObject="setupObject"
          :readonly="locked"
          @update:setupObject="(value) => emit('update:setupObject', value)"
        />
      </template>
    </ElementSettingContainer>
    <ElementSettingContainer data-testid="plan-card-locations">
      <template #setting-title>
        <h2>Location setup</h2>
      </template>
      <template #setting-content>
        <ElementLocationSetup
          :setupObject="setupObject"
          @update:setupObject="(value) => emit('update:setupObject', value)"
        />
      </template>
    </ElementSettingContainer>
    <ElementSettingContainer class="card-grid__wide" data-testid="plan-card-sections">
      <template #setting-title>
        <h2>Section setup</h2>
      </template>
      <template #setting-content>
        <ElementSectionSetup
          :setupObject="setupObject"
          @update:setupObject="(value) => emit('update:setupObject', value)"
        />
        <ul v-if="layoutEntries.length" class="layout-entries" data-testid="plan-layouts">
          <li v-for="entry in layoutEntries" :key="entry.id">
            <RouterLink
              v-if="locked"
              :to="layoutPath(marketId, entry.id)"
              class="btn btn--secondary"
              :data-testid="`plan-layout-${entry.tables === null ? 'start' : 'open'}-${entry.id}`"
            >
              {{ layoutLabel(entry) }}
            </RouterLink>
            <button
              v-else
              type="button"
              class="btn btn--secondary"
              :data-testid="`plan-layout-${entry.tables === null ? 'start' : 'open'}-${entry.id}`"
              @click="emit('openLayout', entry.id)"
            >
              {{ layoutLabel(entry) }}
            </button>
          </li>
        </ul>
      </template>
    </ElementSettingContainer>

    <ElementSettingContainer class="card-grid__wide" data-testid="plan-card-pricing">
      <template #setting-title>
        <h2>Pricing</h2>
      </template>
      <template #setting-content>
        <ElementPricing
          :setupObject="setupObject"
          :questions="choiceQuestions"
          :fixed="locked"
          @update:setupObject="(value) => emit('update:setupObject', value)"
          @held="(held) => emit('held', held)"
        />
      </template>
    </ElementSettingContainer>

    <ElementSettingContainer data-testid="plan-card-intake">
      <template #setting-title>
        <h2>How vendors apply</h2>
      </template>
      <template #setting-content>
        <ElementIntakeMode
          :intakeMode="props.intakeMode"
          :editable="intakeEditable"
          @update:intakeMode="(value) => emit('update:intakeMode', value)"
        />
        <div v-if="!locked" class="csv-start" data-testid="plan-start-from-csv">
          <button
            v-if="!csvStartRefusal"
            type="button"
            class="btn btn--secondary"
            aria-describedby="plan-start-from-csv-help"
            data-testid="plan-start-from-csv-link"
            @click="emit('startFromCsv')"
          >
            Draft from a Google Form's responses
          </button>
          <button
            v-else
            type="button"
            class="btn btn--secondary"
            disabled
            aria-describedby="plan-start-from-csv-help plan-start-from-csv-reason"
            data-testid="plan-start-from-csv-disabled"
          >
            Draft from a Google Form's responses
          </button>
          <p
            id="plan-start-from-csv-help"
            class="csv-start-help"
            data-testid="plan-start-from-csv-help"
          >
            {{ startFromCsvHelp }}
          </p>
          <p
            v-if="csvStartRefusal"
            id="plan-start-from-csv-reason"
            class="csv-start-reason"
            data-testid="plan-start-from-csv-reason"
          >
            {{ csvStartRefusal }}
          </p>
        </div>
      </template>
    </ElementSettingContainer>

    <ElementSettingContainer v-if="!locked" data-testid="plan-card-form">
      <template #setting-title>
        <h2>Application form</h2>
      </template>
      <template #setting-content>
        <p v-if="formGateReason" class="plan-form-gate" data-testid="plan-form-gate">
          {{ formGateReason }}
        </p>
        <p v-else-if="formLockReason" class="plan-form-ready" data-testid="plan-form-locked">
          {{ formLockReason }}
          <button type="button" class="plan-form-link" @click="emit('openForm')">
            See the application form
          </button>
        </p>
        <p v-else-if="formQuestions" class="plan-form-ready" data-testid="plan-form-built">
          Your application form asks {{ formQuestions }} question{{
            formQuestions === 1 ? '' : 's'
          }}
          of your own, beside the essential ones.
          <button type="button" class="plan-form-link" @click="emit('openForm')">
            Open the application form
          </button>
        </p>
        <p v-else class="plan-form-ready" data-testid="plan-form-ready">
          Your plan offers something to apply for, so the form can ask about it.
          <button type="button" class="plan-form-link" @click="emit('openForm')">
            Build the application form
          </button>
        </p>
      </template>
    </ElementSettingContainer>
  </fieldset>
</template>

<style scoped>
.csv-start {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  margin-top: var(--space-3);
}

.csv-start-help {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  line-height: 1.4;
}

.csv-start-reason {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.plan-form-gate,
.plan-form-ready {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.5;
}

.plan-form-link {
  --focus-border-offset: var(--focus-border-width);
  margin-left: var(--space-2);
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--mm-text-link);
  text-decoration: underline;
  cursor: pointer;
}

.plan-body {
  align-self: stretch;
  padding: var(--space-6);
  margin: 0;
  border: 0;
  min-inline-size: 0;
}

.plan-body:disabled :deep(:is(.add-row, .row-remove-button, .dates-remove, .drag-handle)) {
  display: none;
}

.plan-body:disabled :deep(.calendar-day) {
  cursor: default;
}

.plan-body:disabled :deep(.calendar-day:not(.chosen):hover) {
  border-color: transparent;
}

.layout-entries {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-4) 0 0 var(--space-2);
  padding: 0;
  list-style: none;
}
</style>
