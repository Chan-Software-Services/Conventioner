<script setup lang="ts">
import { computed, watch } from 'vue';
import draggable from 'vuedraggable';
import { type ApplicationForm, type ExampleColumn, type FormField } from '@/assets/types/datatypes';
import { applicationFormRefusal } from '@/utils/applicationForm';
import { columnOf, columnsToAdd, questionFrom } from '@/utils/exampleColumns';
import ChoiceField from '@/components/ChoiceField.vue';
import MoveButtons from '@/components/MoveButtons.vue';
import type { PickerGroup } from '@/components/SearchPicker.vue';
import { asksForDiscord, discordUsernameQuestion } from '@/utils/discordQuestion';
import { newRow, type QuestionRow } from '@/utils/questionRows';
import FormFieldEditor from './FormFieldEditor.vue';
import IconAddRound from '@/components/icons/IconAddRound.vue';
import IconClickDrag from '@/components/icons/IconClickDrag.vue';

const props = withDefaults(
  defineProps<{
    applicationForm: ApplicationForm | null;
    readonly?: boolean;
    forApplicants?: boolean;
    exampleColumns?: ExampleColumn[];
  }>(),
  { readonly: false, forApplicants: true, exampleColumns: () => [] },
);

const emit = defineEmits<{
  'update:applicationForm': [form: ApplicationForm];
}>();

const rows = defineModel<QuestionRow[]>('rows', { default: () => [] });

const fields = computed<FormField[]>({
  get: () => props.applicationForm?.fields ?? [],
  set: (newFields) => {
    if (props.readonly) return;
    emit('update:applicationForm', {
      ...props.applicationForm,
      fields: newFields.map((f, i) => ({ ...f, order: i })),
    });
  },
});

watch(
  () => fields.value.length,
  (count) => {
    if (rows.value.length === count) return;
    rows.value = Array.from({ length: count }, (_, at) => rows.value[at] ?? newRow(false));
  },
  { immediate: true },
);
function questionId(field: FormField): number | string {
  const at = fields.value.indexOf(field);
  return rows.value[at]?.id ?? `at-${at}`;
}

const blankOption = computed(() =>
  props.readonly ? null : (applicationFormRefusal(props.applicationForm)?.blankOption ?? null),
);

function blankOptionOf(index: number): number | null {
  return blankOption.value?.field === index ? blankOption.value.option : null;
}

function addField() {
  if (props.readonly) return;
  const newField: FormField = {
    key: '',
    label: '',
    type: 'text',
    required: false,
    options: [],
    helpText: undefined,
    order: fields.value.length,
  };
  rows.value = [...rows.value, newRow(false)];
  fields.value = [...fields.value, newField];
}

const discordOffered = computed(() => !fields.value.some(asksForDiscord));

function addDiscordUsername() {
  if (props.readonly || !discordOffered.value) return;
  rows.value = [...rows.value, newRow(false)];
  fields.value = [...fields.value, discordUsernameQuestion(fields.value)];
}

const columnsOffered = computed(() => columnsToAdd(props.exampleColumns, fields.value));
const columnGroups = computed<PickerGroup[]>(() => [
  { options: columnsOffered.value.map((column) => ({ value: column.key, label: column.label })) },
]);

function addFromFile(key: string) {
  const column = columnsOffered.value.find((c) => c.key === key);
  if (props.readonly || !column) return;
  rows.value = [...rows.value, newRow(true)];
  fields.value = [...fields.value, questionFrom(column, fields.value.length)];
}

function removeField(index: number) {
  if (props.readonly) return;
  rows.value = rows.value.filter((_, i) => i !== index);
  fields.value = fields.value.filter((_, i) => i !== index);
}

function updateField(index: number, field: FormField) {
  fields.value = fields.value.map((f, i) => (i === index ? field : f));
}

function updateKeyTouched(index: number, keyTouched: boolean) {
  if (props.readonly) return;
  rows.value = rows.value.map((row, i) => (i === index ? { ...row, keyTouched } : row));
}

function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

function moveQuestion(from: number, by: -1 | 1) {
  if (props.readonly) return;
  rows.value = moved(rows.value, from, from + by);
  fields.value = moved(fields.value, from, from + by);
}

function onDragChange(event: { moved?: { oldIndex: number; newIndex: number } }) {
  if (!event.moved) return;
  rows.value = moved(rows.value, event.moved.oldIndex, event.moved.newIndex);
}

const fieldCount = computed(() => fields.value.length);
</script>

<template>
  <div class="form-builder" data-testid="form-builder">
    <div class="builder-header">
      <span class="field-count"> {{ fieldCount }} field{{ fieldCount !== 1 ? 's' : '' }} </span>
      <div v-if="!readonly" class="builder-actions">
        <div v-if="columnsOffered.length" class="add-from-file">
          <span class="add-from-file__label" aria-hidden="true">Add from your file</span>
          <ChoiceField
            class="add-from-file__choice"
            model-value=""
            :groups="columnGroups"
            label="Add from your file"
            hide-label
            placeholder="Choose a column"
            testid="form-builder-add-from-file"
            :whole-count="exampleColumns?.length"
            adds
            @update:model-value="addFromFile"
          />
        </div>
        <button
          v-if="discordOffered"
          type="button"
          class="btn btn--secondary"
          data-testid="form-builder-add-discord-button"
          @click="addDiscordUsername"
        >
          Add Discord username
        </button>
        <button class="add-field-btn" @click="addField" data-testid="form-builder-add-field-button">
          <IconAddRound /> Add field
        </button>
      </div>
    </div>

    <div v-if="fields.length === 0" class="empty-state" data-testid="form-builder-empty">
      <p v-if="readonly">This market has no questions of its own.</p>
      <p v-else>No questions of your own yet. Add field adds one.</p>
    </div>

    <draggable
      v-else
      v-model="fields"
      :item-key="questionId"
      handle=".drag-handle"
      ghost-class="drag-ghost"
      :disabled="readonly"
      @change="onDragChange"
      data-testid="form-builder-field-list"
    >
      <template #item="{ element, index }">
        <div class="field-item" data-testid="form-builder-field-item">
          <div v-if="!readonly" class="drag-handle" data-testid="form-builder-drag-handle">
            <IconClickDrag class="drag-handle__icon" />
          </div>
          <div class="field-card">
            <div class="field-card-header">
              <span class="field-ordinal">{{ index + 1 }}.</span>
              <span class="field-label-preview">{{ element.label || '(untitled)' }}</span>
              <span class="field-type-badge">{{ element.type }}</span>
              <span v-if="element.required" class="required-badge">required</span>
              <MoveButtons
                v-if="!readonly"
                :item-label="element.label || `question ${index + 1}`"
                :first="index === 0"
                :last="index === fields.length - 1"
                up-testid="form-builder-move-up"
                down-testid="form-builder-move-down"
                @move="(by) => moveQuestion(index, by)"
              />
              <button
                v-if="!readonly"
                type="button"
                class="btn btn--secondary btn--compact"
                @click="removeField(index)"
                data-testid="form-builder-remove-field-button"
              >
                Remove
              </button>
            </div>
            <FormFieldEditor
              :field="element"
              :index="index"
              :readonly="readonly"
              :forApplicants="forApplicants"
              :keyTouched="rows[index]?.keyTouched ?? false"
              :column="columnOf(element, exampleColumns)"
              :blankOption="blankOptionOf(index)"
              @update:field="(f: FormField) => updateField(index, f)"
              @update:keyTouched="(touched: boolean) => updateKeyTouched(index, touched)"
            />
          </div>
        </div>
      </template>
    </draggable>
  </div>
</template>

<style scoped>
.form-builder {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.builder-header {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
}

.builder-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
}

.add-from-file {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.add-from-file__label {
  font-size: var(--text-sm);
  color: var(--mm-black);
  white-space: nowrap;
}

.add-from-file__choice {
  width: 16rem;
}

.field-count {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.add-field-btn {
  --focus-border: var(--brand-focus);
  display: flex;
  align-items: center;
  min-height: var(--control-height);
  gap: var(--space-1);
  background: var(--brand-fill);
  color: var(--brand-ink);
  border: 1px solid var(--brand-edge);
  border-radius: var(--radius-control);
  padding: var(--space-1) var(--space-4);
  cursor: pointer;
  font-family: var(--font-display);
  font-size: var(--text-sm);
}

.add-field-btn:hover {
  background: var(--brand-fill-hover);
}

.add-field-btn:active {
  background: var(--brand-fill-pressed);
}

.empty-state {
  text-align: center;
  padding: var(--space-12);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.field-item {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-2);
  margin-bottom: var(--space-6);
}

.drag-handle {
  align-self: stretch;
}

.field-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);

  padding: var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.field-card-header {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.field-ordinal {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-black);
}

.field-label-preview {
  font-size: var(--text-sm);
  color: var(--mm-black);
  flex: 1 1 10rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.field-type-badge {
  font-size: var(--text-xs);
  background: var(--mm-beige);
  color: var(--mm-black);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
}

.required-badge {
  font-size: var(--text-xs);
  background: var(--mm-red);
  color: var(--mm-white);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
}

.drag-ghost {
  opacity: 0.4;
}
</style>
