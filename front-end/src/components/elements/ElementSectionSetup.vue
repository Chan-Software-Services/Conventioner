<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { type SetupObject, type SectionObject } from '@/assets/types/datatypes';
import IconAddRound from '@/components/icons/IconAddRound.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';

const props = defineProps<{ setupObject: SetupObject }>();
const emit = defineEmits(['update:setupObject']);

const setupObject = toRef(props, 'setupObject');
const sections = toRef(setupObject.value, 'sections');
const locations = toRef(setupObject.value, 'locations');
const tiers = toRef(setupObject.value, 'tiers');

const container = ref<HTMLElement | null>(null);
const columnTitles = ref<HTMLElement | null>(null);
const rows = ref<HTMLElement | null>(null);

watch(
  () => setupObject.value.sections,
  () => {
    emit('update:setupObject', setupObject.value);
  },
  { deep: true },
);

const hoverIndex = ref<number | null>(null);

const handleCountInput = (index: number, value: number) => {
  if (value < 0 || isNaN(value)) {
    sections.value[index].count = 0;
  }
};

const addRow = () => {
  const newSection: SectionObject = {
    id: crypto.randomUUID(),
    name: '',
    location: null,
    tier: null,
    count: 0,
  };
  sections.value.push(newSection);
};

const removeRow = (index: number | null) => {
  if (index != null) {
    sections.value.splice(index, 1);
  }
};

const layoutCount = (section: SectionObject): number | null => {
  const locationId = section.location?.id;
  if (!locationId) return null;
  const layout = (setupObject.value.floorplans ?? []).find(
    (floorplan) => floorplan.locationId === locationId,
  );
  if (!layout || layout.followsPlan) return null;
  return layout.tables.filter((table) => table.sectionId === section.id).length;
};

const anyFromALayout = computed(() =>
  sections.value.some((section) => layoutCount(section) !== null),
);

const countTables = () => {
  let sum = 0;
  for (let i = 0; i < sections.value.length; i++) {
    sum += layoutCount(sections.value[i]) ?? sections.value[i].count;
  }
  return sum;
};
</script>

<template>
  <div class="container" :class="{ 'container--from-a-layout': anyFromALayout }" ref="container">
    <div class="column-titles row-container" ref="columnTitles">
      <h3>Section name</h3>
      <h3>Location</h3>
      <h3>Tier</h3>
      <h3>Count</h3>
      <h3></h3>
    </div>
    <div class="rows" ref="rows">
      <div
        class="row-container row"
        v-for="(item, index) in sections"
        :key="index"
        @mouseover="hoverIndex = index"
        @mouseleave="hoverIndex = null"
        :data-testid="'setup-section-row-' + index"
      >
        <div class="row-item">
          <div class="input-container">
            <input
              type="text"
              v-model="sections[index].name"
              :aria-label="`Section ${index + 1} name`"
              style="all: unset; font-size: var(--text-sm); width: 100%"
              :data-testid="'setup-section-name-input-' + index"
            />
          </div>
        </div>
        <div class="row-item">
          <select
            class="field field--select"
            v-model="sections[index].location"
            :aria-label="`Section ${index + 1} location`"
            :data-testid="'setup-section-location-select-' + index"
          >
            <option disabled :value="null">{{ 'Location' }}</option>
            <option
              class="display-list"
              v-for="(value, index) in locations"
              :key="index"
              :value="value"
            >
              {{ value.name }}
            </option>
          </select>
        </div>
        <div class="row-item">
          <select
            class="field field--select"
            v-model="sections[index].tier"
            :aria-label="`Section ${index + 1} tier`"
            :data-testid="'setup-section-tier-select-' + index"
          >
            <option disabled :value="null">{{ 'Tier' }}</option>
            <option
              class="display-list"
              v-for="(value, index) in tiers"
              :key="index"
              :value="value"
            >
              {{ value.name }}
            </option>
          </select>
        </div>
        <div v-if="layoutCount(item) !== null" class="row-item">
          <p class="count-from-layout">
            <span :data-testid="'setup-section-count-' + index">{{ layoutCount(item) }}</span>
            <span class="count-source" :data-testid="'setup-section-count-source-' + index">
              from the layout
            </span>
          </p>
        </div>
        <div v-else class="row-item">
          <div class="input-container">
            <input
              type="number"
              v-model="sections[index].count"
              @input="
                handleCountInput(index, Number(($event.target as HTMLInputElement)?.value || NaN))
              "
              style="font-size: var(--text-sm); width: 100%"
              class="number-input"
              :aria-label="`Section ${index + 1} tables`"
              :data-testid="'setup-section-count-input-' + index"
            />
          </div>
        </div>
        <button
          type="button"
          class="row-remove-button"
          :aria-label="`Remove section ${index + 1}`"
          @click="removeRow(index)"
        >
          <IconCloseRound
            :class="{ 'hidden-icon': hoverIndex !== index }"
            class="icon-close-round"
          />
        </button>
      </div>
      <button
        type="button"
        class="add-row"
        aria-label="Add a section"
        data-testid="setup-section-add-button"
        @click="addRow"
      >
        <IconAddRound class="add-row__icon" />
      </button>
    </div>
    <p class="table-count" data-testid="setup-section-total">Total tables: {{ countTables() }}</p>
  </div>
</template>

<style scoped>
.container {
  --section-columns: minmax(0, 1.5fr) minmax(0, 1.3fr) minmax(0, 1fr) 4.5rem 2rem;
  width: 100%;
  height: 100%;

  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.container--from-a-layout {
  --section-columns: minmax(0, 1.5fr) minmax(0, 1.3fr) minmax(0, 1fr) 6.5rem 2rem;
}

.count-from-layout {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.2;
  color: var(--mm-black);
}

.count-source {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  white-space: nowrap;
}

.table-count {
  align-self: flex-start;
  margin: var(--space-2) 0 0 var(--space-2);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.column-titles {
  display: grid;
  grid-template-columns: var(--section-columns);
  width: 100%;
  margin-bottom: var(--space-4);
}

.rows {
  display: flex;
  flex-direction: column;
  width: 100%;

  align-items: center;

  gap: var(--space-2);
}

.row {
  display: grid;
  grid-template-columns: var(--section-columns);
  width: 100%;
  padding-top: var(--space-1);
  padding-bottom: var(--space-1);
}

.row-item {
  display: flex;
  flex-direction: row;
  position: relative;

  padding-left: var(--space-1);
  padding-right: var(--space-1);
  justify-content: center;
  align-items: center;

  border-right: 1px solid var(--mm-border);
}

.row-item:last-of-type {
  border: none;
}

.input-container {
  width: 100%;
  border-radius: var(--radius-card);
}

input::-webkit-outer-spin-button,
input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

input[type='number'] {
  -moz-appearance: textfield;
}

.row-remove-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 24px;
  min-height: 24px;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
}

.icon-close-round {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
  cursor: pointer;
}

.number-input {
  all: unset;
  font-size: var(--text-sm);
  width: 100%;
}

.number-input::-webkit-outer-spin-button,
.number-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.number-input[type='number'] {
  -moz-appearance: textfield;
}
</style>
