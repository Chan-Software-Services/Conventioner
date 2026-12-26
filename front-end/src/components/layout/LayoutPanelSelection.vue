<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import type { FloorplanTable, TableTypeObject } from '@/assets/types/datatypes';
import RowMenu from '@/components/RowMenu.vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import { plural } from '@/utils/utils';
import { placeInMetres, tableCode, type LayoutSection } from './layoutDrawing';
import type { Alignment } from './layoutGeometry';
import { MAX_LENGTH_CM } from './layoutLength';
import { rowFieldErrors } from './layoutRow';

export type Arrangement = Alignment | 'across' | 'down';

const props = defineProps<{
  tables: readonly FloorplanTable[];
  sections: readonly LayoutSection[];
  tableTypes: readonly TableTypeObject[];
  settled?: boolean;
  typesSettled?: boolean;
  followsPlan?: boolean;
}>();

const emit = defineEmits<{
  turn: [];
  remove: [];
  duplicate: [];
  arrange: [how: Arrangement];
  section: [sectionId: string | null];
  type: [tableTypeId: string];
  row: [count: number];
  number: [number: number];
}>();

const titleId = useId();
const sectionFieldId = useId();
const typeFieldId = useId();
const rowFormId = useId();
const rowCountId = useId();
const numberFieldId = useId();
const numberErrorId = useId();

const MOST_IN_A_ROW = 100;
const rowOpen = ref(false);
const rowCount = ref('5');
const rowAsked = computed(() => {
  const count = Number(rowCount.value);
  return Number.isInteger(count) && count >= 1 && count <= MOST_IN_A_ROW ? count : null;
});

const gapRefusal = computed(() =>
  rowFieldErrors().gap
    ? `Row of tables' gap is no length. Type it in centimetres, 0 to ${MAX_LENGTH_CM.toLocaleString('en')}, with Row of tables on.`
    : '',
);
const rowGapErrorId = useId();

function addRow() {
  if (rowAsked.value !== null && !gapRefusal.value) emit('row', rowAsked.value);
}

watch(
  () => props.tables.length === 1 && !props.settled,
  (open) => {
    if (!open) rowOpen.value = false;
  },
);

const NO_SECTION = 'Table in no section';
const MIXED = '\u0000mixed';

function sectionOf(table: FloorplanTable) {
  if (table.number === null) return null;
  return props.sections.find(({ section }) => section.id === table.sectionId)?.section ?? null;
}

const counts = computed(() => {
  const counted = new Map<string | null, number>();
  for (const table of props.tables) {
    const id = sectionOf(table)?.id ?? null;
    counted.set(id, (counted.get(id) ?? 0) + 1);
  }
  const parts = props.sections
    .filter(({ section }) => counted.has(section.id))
    .map(({ section }) => `${counted.get(section.id)} in ${section.name}`);
  if (counted.has(null)) parts.push(`${counted.get(null)} in no section`);
  return parts.join(', ');
});

const typeSettled = computed(() => props.typesSettled ?? props.settled);

const numbered = computed(() => {
  if (!props.followsPlan || props.tables.length !== 1) return null;
  const table = props.tables[0];
  const section = sectionOf(table);
  return section ? { id: table.id, number: table.number, count: section.count } : null;
});
const numberTyped = ref('');
const numberError = ref('');
watch(
  () => numbered.value && `${numbered.value.id}:${numbered.value.number}`,
  () => {
    numberTyped.value = String(numbered.value?.number ?? '');
    numberError.value = '';
  },
  { immediate: true },
);

function setNumber() {
  const held = numbered.value;
  if (!held) return;
  const typed = numberTyped.value.trim();
  const number = /^\d+$/.test(typed) ? Number(typed) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > held.count) {
    numberError.value = `Type a number from 1 to ${held.count}.`;
    return;
  }
  numberError.value = '';
  if (number !== held.number) emit('number', number);
}

const one = computed(() => {
  if (props.tables.length !== 1) return null;
  const table = props.tables[0];
  return {
    code: tableCode(table, sectionOf(table)) ?? NO_SECTION,
    position: placeInMetres(table),
  };
});

function shared(values: string[]): string {
  return values.every((value) => value === values[0]) ? (values[0] ?? '') : MIXED;
}

const sectionValue = computed(() =>
  shared(props.tables.map((table) => sectionOf(table)?.id ?? '')),
);
const typeValue = computed(() => shared(props.tables.map((table) => table.tableTypeId)));
const typeKnown = computed(
  () => typeValue.value === MIXED || props.tableTypes.some((type) => type.id === typeValue.value),
);

function chosen(event: Event): string {
  return (event.target as HTMLSelectElement).value;
}

const ARRANGEMENTS: readonly { id: Arrangement; label: string }[] = [
  { id: 'left', label: 'Align left' },
  { id: 'centre', label: 'Align centre' },
  { id: 'right', label: 'Align right' },
  { id: 'top', label: 'Align top' },
  { id: 'middle', label: 'Align middle' },
  { id: 'bottom', label: 'Align bottom' },
  { id: 'across', label: 'Space evenly across' },
  { id: 'down', label: 'Space evenly down' },
];
</script>

<template>
  <section :aria-labelledby="titleId" data-testid="layout-panel-selection">
    <h2 :id="titleId" class="selection-title" data-testid="layout-selection-title">
      <template v-if="one">{{ one.code }}</template>
      <template v-else-if="tables.length">
        {{ plural(tables.length, 'table', 'tables') }} selected
      </template>
      <template v-else>Selection</template>
    </h2>
    <p v-if="!tables.length" class="selection-text" data-testid="layout-selection-none">
      Select tables to change them.
    </p>
    <template v-else>
      <p v-if="!one" class="selection-text" data-testid="layout-selection-counts">{{ counts }}</p>
      <div class="selection-fields">
        <label class="selection-field-name" :for="sectionFieldId">Section</label>
        <select
          :id="sectionFieldId"
          class="field field--select"
          :value="sectionValue"
          :disabled="settled"
          data-testid="layout-selection-section"
          @change="emit('section', chosen($event) || null)"
        >
          <option v-if="sectionValue === MIXED" :value="MIXED" disabled>Mixed</option>
          <option v-for="{ section } in sections" :key="section.id" :value="section.id">
            {{ section.name || 'Unnamed section' }}
          </option>
          <option value="">No section</option>
        </select>
        <label class="selection-field-name" :for="typeFieldId">Table type</label>
        <select
          :id="typeFieldId"
          class="field field--select"
          :value="typeValue"
          :disabled="typeSettled"
          data-testid="layout-selection-type"
          @change="emit('type', chosen($event))"
        >
          <option v-if="typeValue === MIXED" :value="MIXED" disabled>Mixed</option>
          <option v-else-if="!typeKnown" :value="typeValue" disabled>Unknown type</option>
          <option v-for="type in tableTypes" :key="type.id" :value="type.id">
            {{ type.name }}
          </option>
        </select>
        <template v-if="numbered">
          <label class="selection-field-name" :for="numberFieldId">Number</label>
          <div class="selection-number">
            <input
              :id="numberFieldId"
              v-model="numberTyped"
              class="field selection-number-field"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              :aria-invalid="numberError ? 'true' : undefined"
              :aria-describedby="numberError ? numberErrorId : undefined"
              data-testid="layout-selection-number"
              @change="setNumber"
              @keydown.enter.prevent="setNumber"
            />
            <p
              v-if="numberError"
              :id="numberErrorId"
              class="selection-number-error"
              data-testid="layout-selection-number-error"
            >
              {{ numberError }}
            </p>
          </div>
        </template>
        <template v-if="one">
          <span class="selection-field-name">Position</span>
          <span class="selection-position" data-testid="layout-selection-position">
            {{ one.position }}
          </span>
        </template>
      </div>
      <div class="selection-actions">
        <button
          type="button"
          class="btn btn--secondary"
          data-testid="layout-selection-turn"
          @click="emit('turn')"
        >
          Turn 90°
        </button>
        <button
          type="button"
          class="btn btn--secondary"
          :disabled="settled"
          data-testid="layout-selection-duplicate"
          @click="emit('duplicate')"
        >
          Duplicate
        </button>
        <RowMenu
          v-if="tables.length > 1"
          class="selection-align"
          label="Align the selected tables"
          :items="ARRANGEMENTS"
          testid="layout-selection-align"
          @select="emit('arrange', $event as Arrangement)"
        >
          <template #trigger>
            Align
            <IconExpandDown class="selection-align-chevron" aria-hidden="true" />
          </template>
        </RowMenu>
        <button
          v-if="one"
          type="button"
          class="btn btn--secondary"
          :aria-expanded="rowOpen"
          :aria-controls="rowFormId"
          :disabled="settled"
          data-testid="layout-selection-row"
          @click="rowOpen = !rowOpen"
        >
          Row of N…
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--destructive"
          :disabled="settled"
          data-testid="layout-selection-remove"
          @click="emit('remove')"
        >
          Remove
        </button>
      </div>
      <form
        v-if="one"
        v-show="rowOpen"
        :id="rowFormId"
        class="selection-row"
        data-testid="layout-selection-row-form"
        @submit.prevent="addRow"
      >
        <label class="selection-field-name" :for="rowCountId">Tables to add</label>
        <input
          :id="rowCountId"
          v-model="rowCount"
          class="field selection-row-count"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          :aria-describedby="gapRefusal ? rowGapErrorId : undefined"
          data-testid="layout-selection-row-count"
        />
        <button
          type="submit"
          class="btn btn--secondary"
          :disabled="rowAsked === null || !!gapRefusal"
          data-testid="layout-selection-row-add"
        >
          Add row
        </button>
        <p class="selection-row-note">
          They go on along {{ one.code }}'s line, with the gap of Row of tables.
        </p>
        <p
          v-if="gapRefusal"
          :id="rowGapErrorId"
          class="selection-row-error"
          data-testid="layout-selection-row-gap-error"
        >
          {{ gapRefusal }}
        </p>
      </form>
    </template>
  </section>
</template>

<style scoped>
.selection-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.selection-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.selection-fields {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-2) var(--space-3);
  width: 100%;
  font-size: var(--text-sm);
}

.selection-field-name {
  color: var(--mm-text-muted);
  white-space: nowrap;
}

.selection-position {
  text-align: right;
}

.selection-number {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-1);
}

.selection-number-field {
  width: 4.5rem;
}

.selection-number-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
  text-align: right;
}

.selection-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.selection-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  width: 100%;
  font-size: var(--text-sm);
}

.selection-row-count {
  width: 4.5rem;
}

.selection-row-note {
  flex: 1 0 100%;
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.selection-row-error {
  flex: 1 0 100%;
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.selection-align :deep(.row-menu-button--words) {
  height: var(--control-height);
  padding: 0 var(--space-4);
  border: 1px solid var(--mm-border);
  background: var(--mm-white);
}

.selection-align :deep(.row-menu-button--words:hover),
.selection-align :deep(.row-menu-button--words[aria-expanded='true']) {
  background: var(--mm-white-hover);
}

.selection-align-chevron {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}
</style>
