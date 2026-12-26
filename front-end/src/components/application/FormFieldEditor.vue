<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { type ExampleColumn, type FormField } from '@/assets/types/datatypes';
import IconAddRound from '@/components/icons/IconAddRound.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import { FIELD_TYPES } from '@/utils/applicationForm';
import {
  answersToOffer,
  fileAnswers,
  fileOptions,
  optionsForType,
  sameOptions,
} from '@/utils/exampleColumns';
import { useFold } from '@/utils/useFold';

const FIRST_OPTIONS = 20;

const props = withDefaults(
  defineProps<{
    field: FormField;
    index: number;
    readonly?: boolean;
    keyTouched?: boolean;
    forApplicants?: boolean;
    column?: ExampleColumn | null;
    blankOption?: number | null;
  }>(),
  { readonly: false, keyTouched: false, forApplicants: true, column: null, blankOption: null },
);

const emit = defineEmits<{
  'update:field': [field: FormField];
  'update:keyTouched': [touched: boolean];
}>();

const local = computed(() => props.field);

const {
  button: foldButton,
  list: optionRows,
  rest: optionsFolded,
  rowTabindex,
  shown: shownOptions,
  toggle: toggleOptions,
  unfolded: optionsUnfolded,
} = useFold(
  () => local.value.options,
  () => FIRST_OPTIONS,
);

watch(
  () => props.blankOption,
  (at) => {
    if (at !== null && at >= FIRST_OPTIONS) optionsUnfolded.value = true;
  },
  { immediate: true },
);

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function emitUpdate(patch: Partial<FormField>) {
  if (props.readonly) return;
  emit('update:field', { ...local.value, ...patch });
}

function updateLabel(label: string) {
  emitUpdate(props.keyTouched ? { label } : { label, key: slugify(label) });
}

const keyTyped = ref(false);

const keyKept = computed(
  () => !props.readonly && !!props.column && props.keyTouched && !keyTyped.value,
);

function updateKey(key: string) {
  if (props.readonly || keyKept.value) return;
  keyTyped.value = true;
  emit('update:keyTouched', Boolean(key));
  emitUpdate({ key });
}

function keyBlurred() {
  if (props.readonly || local.value.key) return;
  emitUpdate({ key: slugify(local.value.label) });
}

function changeType(type: string) {
  emitUpdate({ type, options: optionsForType(local.value, type, props.column) });
}

const optionsFromFile = computed(() =>
  props.column ? fileOptions(props.column, local.value.type) : [],
);
const filledFromFile = computed(
  () => optionsFromFile.value.length > 0 && sameOptions(local.value.options, optionsFromFile.value),
);

function useFileOptions() {
  emitUpdate({ options: [...optionsFromFile.value] });
}

const optionsOfferAnswers = computed(
  () => !props.readonly && !!props.column && fileAnswers(props.column, local.value.type).length > 0,
);

function answersGroups(at: number): PickerGroup[] {
  if (!props.column) return [];
  const answers = answersToOffer(props.column, local.value.type, local.value.options, at);
  return [{ options: answers.map((answer) => ({ value: answer, label: answer })) }];
}

function answerMatches(option: PickerOption, words: string): boolean {
  return option.label.toLowerCase().includes(words.toLowerCase());
}

async function addOption() {
  const landsPastFold = !optionsUnfolded.value && local.value.options.length >= FIRST_OPTIONS;
  emitUpdate({ options: [...local.value.options, ''] });
  if (!landsPastFold) return;
  optionsUnfolded.value = true;
  await nextTick();
  optionRows.value?.children[local.value.options.length - 1]?.scrollIntoView({ block: 'center' });
}

function removeOption(idx: number) {
  const opts = [...local.value.options];
  opts.splice(idx, 1);
  emitUpdate({ options: opts });
}

function updateOption(idx: number, value: string) {
  const opts = [...local.value.options];
  opts[idx] = value;
  emitUpdate({ options: opts });
}
</script>

<template>
  <div class="field-editor">
    <div class="field-row">
      <label class="field-label" :for="`question-${index}-label`">Label</label>
      <input
        :id="`question-${index}-label`"
        class="field field--compact field-input"
        :value="local.label"
        @input="updateLabel(($event.target as HTMLInputElement).value)"
        :disabled="readonly"
        placeholder="e.g. Business name"
        data-testid="form-field-label-input"
      />
    </div>

    <div class="field-row">
      <label class="field-label" :for="`question-${index}-key`">Key</label>
      <div class="key-control">
        <input
          :id="`question-${index}-key`"
          class="field field--compact field-input field-input-sm key-input"
          :value="local.key"
          @input="updateKey(($event.target as HTMLInputElement).value)"
          @blur="keyBlurred()"
          :disabled="readonly"
          :readonly="keyKept"
          :aria-describedby="keyKept ? `question-${index}-key-kept` : undefined"
          placeholder="auto-generated from label"
          data-testid="form-field-key-input"
        />
        <p
          v-if="keyKept"
          :id="`question-${index}-key-kept`"
          class="file-note"
          data-testid="form-field-key-kept"
        >
          Kept to match its column in your file.
        </p>
      </div>
    </div>

    <div class="field-row">
      <label class="field-label" :for="`question-${index}-type`">Type</label>
      <select
        :id="`question-${index}-type`"
        class="field field--select field--compact field-input"
        :value="local.type"
        @change="changeType(($event.target as HTMLSelectElement).value)"
        :disabled="readonly"
        data-testid="form-field-type-select"
      >
        <option v-for="ft in FIELD_TYPES" :key="ft.value" :value="ft.value">
          {{ ft.label }}
        </option>
      </select>
    </div>

    <div class="field-row field-row-checkbox">
      <label class="field-label" :for="`question-${index}-required`">Required</label>
      <input
        :id="`question-${index}-required`"
        type="checkbox"
        :checked="local.required"
        @change="emitUpdate({ required: ($event.target as HTMLInputElement).checked })"
        :disabled="readonly"
        data-testid="form-field-required-checkbox"
      />
    </div>

    <div class="field-row" v-if="local.type === 'select' || local.type === 'multi_select'">
      <span :id="`question-${index}-options`" class="field-label">Options</span>
      <div
        ref="optionRows"
        class="options-list"
        role="group"
        :aria-labelledby="`question-${index}-options`"
      >
        <div
          v-for="(opt, optIdx) in shownOptions"
          :key="optIdx"
          class="option-row"
          data-testid="form-field-option-row"
          :tabindex="rowTabindex(optIdx)"
        >
          <SearchPicker
            v-if="optionsOfferAnswers"
            class="option-picker"
            compact
            :model-value="opt"
            :groups="answersGroups(optIdx)"
            :finds="answerMatches"
            :label="`Option ${optIdx + 1}`"
            :placeholder="`Option ${optIdx + 1}`"
            testid="form-field-option"
            hide-label
            none-word="Nothing"
            accepts-typed
            words-are-value
            @update:model-value="updateOption(optIdx, $event as string)"
          />
          <input
            v-else
            class="field field--compact field-input"
            :value="opt"
            @input="updateOption(optIdx, ($event.target as HTMLInputElement).value)"
            :disabled="readonly"
            :placeholder="`Option ${optIdx + 1}`"
            :aria-label="`Option ${optIdx + 1}`"
            data-testid="form-field-option-input"
          />
          <button
            v-if="!readonly"
            type="button"
            class="icon-button icon-remove"
            :aria-label="`Remove option ${optIdx + 1}`"
            @click="removeOption(optIdx)"
            data-testid="form-field-remove-option-button"
          >
            <IconCloseRound />
          </button>
        </div>
        <button
          v-if="optionsFolded"
          ref="foldButton"
          type="button"
          class="btn btn--secondary btn--compact options-action"
          data-testid="form-field-options-fold"
          @click="toggleOptions"
        >
          <template v-if="optionsUnfolded">Show fewer</template>
          <template v-else>Show all {{ local.options.length }} options</template>
          <span v-if="local.label" class="visually-hidden"> for {{ local.label }}</span>
        </button>
        <button
          v-if="!readonly"
          type="button"
          class="add-option-btn"
          @click="addOption"
          data-testid="form-field-add-option-button"
        >
          <IconAddRound /> Add option
        </button>
        <template v-if="!readonly">
          <p v-if="filledFromFile" class="file-note" data-testid="form-field-options-from-file">
            Filled from the answers in your file.
          </p>
          <button
            v-else-if="optionsFromFile.length"
            type="button"
            class="btn btn--secondary btn--compact options-action"
            @click="useFileOptions"
            data-testid="form-field-use-file-options-button"
          >
            Use the answers in your file
          </button>
        </template>
      </div>
    </div>

    <div v-if="forApplicants" class="field-row">
      <label class="field-label" :for="`question-${index}-help`">Help text</label>
      <input
        :id="`question-${index}-help`"
        class="field field--compact field-input"
        :value="local.helpText || ''"
        @input="emitUpdate({ helpText: ($event.target as HTMLInputElement).value || undefined })"
        :disabled="readonly"
        placeholder="Optional hint shown to applicants"
        data-testid="form-field-help-input"
      />
    </div>
  </div>
</template>

<style scoped>
.field-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
}

.field-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.field-row-checkbox {
  gap: var(--space-1);
}

.field-row:has(.options-list) {
  align-items: flex-start;
}

.field-label {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: var(--control-height-compact);
  margin-bottom: 0;

  font-size: var(--text-xs);
  line-height: normal;
  color: var(--mm-black);
  width: 65px;
  flex-shrink: 0;
  text-align: right;
}

.field-input {
  flex: 1;
  font-size: var(--text-xs);
}

.field-input-sm {
  max-width: 200px;
  flex: 0 1 auto;
}

.key-control {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}

.field-row:has(.key-control > p) {
  align-items: flex-start;
}

.key-input[readonly] {
  background-color: var(--mm-beige);
}

.options-list {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.option-row {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-1);
}

.option-picker {
  flex: 1;
  min-width: 0;
}

.option-picker :deep(.field) {
  font-size: var(--text-xs);
}

.icon-button {
  background: none;
  border: none;
  cursor: pointer;
  padding: var(--space-hairline);
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-remove {
  height: var(--control-height-compact);
  color: var(--mm-red);
}

.file-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.options-action {
  align-self: flex-start;
}

.add-option-btn {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  background: none;
  border: 1px dashed var(--mm-border);
  border-radius: var(--radius-control);
  padding: var(--space-1) var(--space-2);
  min-height: var(--target-min);
  cursor: pointer;
  font-size: var(--text-xs);
  color: var(--mm-black);
}
</style>
