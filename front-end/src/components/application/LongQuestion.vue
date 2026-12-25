<script lang="ts">
import type { FormField } from '@/assets/types/datatypes';
import { COMBOBOX_PAST } from '@/components/ChoiceField.vue';

export const isLongQuestion = (field: FormField) =>
  (field.type === 'select' || field.type === 'multi_select') &&
  field.options.length > COMBOBOX_PAST;
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { COMBOBOX_CAP, labelHolds } from '@/components/ChoiceField.vue';
import SearchPicker, { type PickerGroup } from '@/components/SearchPicker.vue';

const props = defineProps<{
  field: FormField;
  modelValue: unknown;
  testid: string;
  fieldId: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  previewing?: boolean;
  compact?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string | string[]] }>();

const name = computed(() => (props.field.required ? `${props.field.label} *` : props.field.label));
const groups = computed<PickerGroup[]>(() => [
  { options: props.field.options.map((option) => ({ value: option, label: option })) },
]);
const several = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []));
const one = computed(() => (props.modelValue as string | null | undefined) ?? '');
const answered = computed(() =>
  props.field.type === 'multi_select' ? several.value.length > 0 : Boolean(one.value),
);
const placeholder = computed(() => {
  if (!props.disabled || props.previewing) return 'Find an answer';
  return answered.value ? undefined : 'No answer chosen';
});
const common = computed(() => ({
  groups: groups.value,
  finds: labelHolds,
  cap: COMBOBOX_CAP,
  label: name.value,
  placeholder: placeholder.value,
  testid: props.testid,
  fieldId: props.fieldId,
  disabled: props.disabled,
  compact: props.compact,
  invalid: props.invalid,
  describedBy: props.describedBy,
  hideLabel: true,
  noneWord: 'Nothing',
}));
</script>

<template>
  <SearchPicker
    v-if="field.type === 'multi_select'"
    v-bind="common"
    multiple
    :model-value="several"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <SearchPicker
    v-else
    v-bind="common"
    :model-value="one"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>
