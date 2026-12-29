<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import type { TableTypeObject } from '@/assets/types/datatypes';
import RowMenu from '@/components/RowMenu.vue';
import { getApiErrorMessage } from '@/utils/api';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { Refusal } from '@/utils/useSubmit';
import { plural } from '@/utils/utils';
import LayoutSavedTypesDialog from './LayoutSavedTypesDialog.vue';
import LayoutSaveTypesDialog from './LayoutSaveTypesDialog.vue';
import LayoutTypeDialog from './LayoutTypeDialog.vue';
import {
  LayoutNotSaved,
  MAX_TABLE_TYPES,
  sizeInWords,
  typeInUse,
  withSavedTypes,
  type SavedTypes,
} from './layoutTypes';

const props = withDefaults(
  defineProps<{
    tableTypes: readonly TableTypeObject[];
    counts: ReadonlyMap<string, number>;
    save?: (types: TableTypeObject[]) => Promise<void>;
    listSaved?: () => Promise<SavedTypes[]>;
    saveAs?: (name: string) => Promise<void>;
    settled?: boolean;
    writeOut?: boolean;
  }>(),
  {
    settled: false,
    writeOut: false,
    save: async () => {},
    listSaved: async () => [],
    saveAs: async () => {},
  },
);

const titleId = useId();
const FAILED = 'The table types could not be saved. Try again in a moment.';

const failure = (err: unknown) =>
  err instanceof LayoutNotSaved ? err.message : getApiErrorMessage(err, FAILED);

const countOf = (type: TableTypeObject) => props.counts.get(type.id) ?? 0;

const said = ref<{ words: string; refused: boolean } | null>(null);

const card = ref<HTMLElement | null>(null);
const editing = ref<TableTypeObject | null | undefined>(undefined);
const usingSaved = ref(false);
const savingAs = ref(false);

const typeSubmission = useDialogSubmit({ opening: () => editing.value, failure: FAILED });
const savedSubmission = useDialogSubmit({ opening: () => usingSaved.value, failure: FAILED });
const saveAsSubmission = useDialogSubmit({ opening: () => savingAs.value, failure: FAILED });
const removing = ref(false);
const writing = computed(
  () =>
    props.writeOut ||
    removing.value ||
    typeSubmission.sending.value ||
    savedSubmission.sending.value ||
    saveAsSubmission.sending.value,
);

const others = computed(() => props.tableTypes.filter((type) => type.id !== editing.value?.id));
const full = computed(() => props.tableTypes.length >= MAX_TABLE_TYPES);

function open(dialog: 'add' | 'saved' | 'save', type?: TableTypeObject) {
  said.value = null;
  if (dialog === 'add') editing.value = type ?? null;
  else if (dialog === 'saved') usingSaved.value = true;
  else savingAs.value = true;
}

function closeAll() {
  editing.value = undefined;
  usingSaved.value = false;
  savingAs.value = false;
}

function held(submission: typeof typeSubmission, write: () => Promise<void>, done: string) {
  void submission.submit(write, {
    done: () => {
      closeAll();
      said.value = { words: done, refused: false };
    },
    refused: (err) => (err instanceof LayoutNotSaved ? err.message : undefined),
  });
}

function submitType(type: TableTypeObject) {
  const known = props.tableTypes.some((one) => one.id === type.id);
  const next = known
    ? props.tableTypes.map((one) => (one.id === type.id ? type : one))
    : [...props.tableTypes, type];
  held(
    typeSubmission,
    () => props.save(next),
    known ? `Saved ${type.name}.` : `Added ${type.name}.`,
  );
}

function useSaved(saved: SavedTypes) {
  const next = withSavedTypes(props.tableTypes, saved);
  const added = next.length - props.tableTypes.length;
  held(
    savedSubmission,
    async () => {
      if (!added) throw new Refusal(`This market has every type ${saved.name} holds.`);
      if (next.length > MAX_TABLE_TYPES) {
        throw new Refusal(`A market keeps at most ${MAX_TABLE_TYPES} table types.`);
      }
      await props.save(next);
    },
    `Added ${plural(added, 'type', 'types')} from ${saved.name}.`,
  );
}

function saveUnderName(name: string) {
  held(saveAsSubmission, () => props.saveAs(name), `Saved these types as ${name}.`);
}

async function remove(type: TableTypeObject) {
  said.value = null;
  const count = countOf(type);
  if (count) {
    said.value = { words: typeInUse(count, type.name), refused: true };
    return;
  }
  removing.value = true;
  try {
    await props.save(props.tableTypes.filter((one) => one.id !== type.id));
    said.value = { words: `Removed ${type.name}.`, refused: false };
  } catch (err: unknown) {
    said.value = { words: failure(err), refused: true };
  } finally {
    removing.value = false;
  }
  await nextTick();
  card.value?.querySelector<HTMLButtonElement>('[data-testid="layout-types-add"]')?.focus();
}

const MENU = [
  { id: 'edit', label: 'Edit' },
  { id: 'remove', label: 'Remove' },
];

function onMenu(type: TableTypeObject, item: string) {
  if (item === 'edit') open('add', type);
  else void remove(type);
}
</script>

<template>
  <section ref="card" :aria-labelledby="titleId" data-testid="layout-panel-types">
    <h2 :id="titleId" class="types-title">Table types</h2>
    <p v-if="!tableTypes.length" class="types-none">This market has no table types yet.</p>
    <ul v-else class="types-list">
      <li v-for="type in tableTypes" :key="type.id" class="types-row" data-testid="layout-type-row">
        <span class="types-name">
          {{ type.name }}
          <span class="types-size" data-testid="layout-type-size">{{ sizeInWords(type) }}</span>
        </span>
        <span class="types-count" data-testid="layout-type-count">
          {{ plural(countOf(type), 'table', 'tables') }}
        </span>
        <RowMenu
          :label="`Edit or remove ${type.name}`"
          :items="MENU"
          :disabled="settled"
          :held="writing"
          :testid="`layout-type-menu-${type.id}`"
          @select="onMenu(type, $event)"
        />
      </li>
    </ul>
    <p
      v-if="said"
      class="types-said"
      :class="{ 'types-said--refused': said.refused }"
      :role="said.refused ? 'alert' : 'status'"
      data-testid="layout-types-said"
    >
      {{ said.words }}
    </p>
    <div class="types-actions">
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        :disabled="writing || full || settled"
        data-testid="layout-types-add"
        @click="open('add')"
      >
        Add a type
      </button>
      <div class="types-saved">
        <button
          type="button"
          class="btn btn--secondary btn--compact"
          :disabled="writing || full || settled"
          data-testid="layout-types-use-saved"
          @click="open('saved')"
        >
          Use saved types
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--compact"
          :disabled="writing || !tableTypes.length"
          data-testid="layout-types-save"
          @click="open('save')"
        >
          Save these types
        </button>
      </div>
    </div>

    <Teleport to="body">
      <LayoutTypeDialog
        :open="editing !== undefined"
        :type="editing ?? null"
        :others="others"
        :submission="typeSubmission"
        @close="closeAll"
        @submit="submitType"
      />
      <LayoutSavedTypesDialog
        :open="usingSaved"
        :list="listSaved"
        :submission="savedSubmission"
        @close="closeAll"
        @use="useSaved"
      />
      <LayoutSaveTypesDialog
        :open="savingAs"
        :count="tableTypes.length"
        :submission="saveAsSubmission"
        @close="closeAll"
        @save="saveUnderName"
      />
    </Teleport>
  </section>
</template>

<style scoped>
.types-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.types-none {
  margin: 0;
  font-size: var(--text-sm);
}

.types-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-self: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
}

.types-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
}

.types-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.types-size {
  display: block;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.types-count {
  white-space: nowrap;
}

.types-said {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.types-said--refused {
  color: var(--mm-text-red-on-tint);
}

.types-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
}

.types-saved {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
