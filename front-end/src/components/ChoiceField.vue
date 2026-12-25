<script lang="ts">
import { LIST_FIND_FROM } from '@/components/ListFrame.vue';
import type { PickerOption } from '@/components/SearchPicker.vue';

export const COMBOBOX_PAST = LIST_FIND_FROM;

export const COMBOBOX_CAP = 50;

export const labelHolds = (option: PickerOption, words: string) =>
  option.label.toLowerCase().includes(words.toLowerCase());
</script>

<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import SearchPicker, { type PickerGroup } from '@/components/SearchPicker.vue';

const props = defineProps<{
  modelValue: string;
  groups: PickerGroup[];
  label: string;
  testid: string;
  name?: string;
  hideLabel?: boolean;
  placeholder?: string;
  wholeCount?: number;
  finds?: (option: PickerOption, words: string) => boolean;
  writes?: boolean;
  adds?: boolean;
  disabled?: boolean;
  describedBy?: string;
  fieldId?: string;
  noneRow?: string;
  leads?: PickerOption[];
  listInFlow?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const isField = computed(
  () =>
    (props.wholeCount ?? props.groups.reduce((count, group) => count + group.options.length, 0)) >
    COMBOBOX_PAST,
);

const fieldLeads = computed<PickerOption[]>(() => [
  ...(props.noneRow && props.modelValue ? [{ value: '', label: props.noneRow }] : []),
  ...(props.leads ?? []),
]);

const rowWords = (option: PickerOption) =>
  option.detail ? `${option.label} - ${option.detail}` : option.label;

const generatedId = useId();
const selectId = computed(() => props.fieldId ?? generatedId);
const select = ref<HTMLSelectElement | null>(null);

function selected(event: Event): void {
  const element = event.target as HTMLSelectElement;
  emit('update:modelValue', element.value);
  if (props.adds) element.value = '';
}
const picker = ref<InstanceType<typeof SearchPicker> | null>(null);

function open(): boolean {
  if (picker.value) return picker.value.show();
  const element = select.value;
  element?.focus();
  try {
    if (!element?.showPicker) return false;
    element.showPicker();
    return true;
  } catch {
    return false;
  }
}

function showHeld(): void {
  picker.value?.showChoice();
  if (select.value) select.value.value = props.modelValue;
}

defineExpose({ open, showHeld });
</script>

<template>
  <SearchPicker
    v-if="isField"
    ref="picker"
    class="choice-field-picker"
    :model-value="modelValue"
    :groups="groups"
    :leads="fieldLeads"
    :finds="finds ?? labelHolds"
    :label="label"
    :placeholder="placeholder"
    :testid="testid"
    :cap="COMBOBOX_CAP"
    :hide-label="hideLabel"
    :holds-choice="writes"
    :clears-on-choice="adds"
    :disabled="disabled"
    :described-by="describedBy"
    :field-id="fieldId"
    :list-over="!listInFlow"
    none-word="Nothing"
    hides-emptied-groups
    @update:model-value="emit('update:modelValue', $event as string)"
  />
  <div v-else>
    <label :for="selectId" :class="hideLabel ? 'visually-hidden' : 'field-label'">{{
      label
    }}</label>
    <select
      :id="selectId"
      ref="select"
      class="field field--select"
      :value="modelValue"
      :name="name"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :data-testid="testid"
      @change="selected"
    >
      <option v-if="placeholder !== undefined" value="">{{ placeholder }}</option>
      <option
        v-for="option in leads"
        :key="option.value"
        :value="option.value"
        :disabled="option.disabled"
      >
        {{ rowWords(option) }}
      </option>
      <template v-for="(group, at) in groups" :key="group.label ?? at">
        <optgroup v-if="group.label && group.options.length" :label="group.label">
          <option
            v-for="option in group.options"
            :key="option.value"
            :value="option.value"
            :disabled="option.disabled"
          >
            {{ rowWords(option) }}
          </option>
        </optgroup>
        <template v-else-if="!group.label">
          <option
            v-for="option in group.options"
            :key="option.value"
            :value="option.value"
            :disabled="option.disabled"
          >
            {{ rowWords(option) }}
          </option>
        </template>
      </template>
    </select>
  </div>
</template>

<style scoped>
.choice-field-picker.search-picker--list-over :deep(.search-picker-list) {
  left: auto;
  width: max(100%, min(22rem, calc(100vw - var(--space-8) - var(--space-8))));
}
</style>
