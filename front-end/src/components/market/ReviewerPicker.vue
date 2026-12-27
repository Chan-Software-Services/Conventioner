<script setup lang="ts">
import { computed, useId } from 'vue';
import SearchPicker from '@/components/SearchPicker.vue';
import type { PickerOption } from '@/components/SearchPicker.vue';
import { PEOPLE_CAP, findsPerson, personOption } from '@/utils/personChoice';
import { CAN_NO_LONGER_REVIEW, PICKER_HINT, pickerChoices } from '@/utils/reviewTeam';

const props = defineProps<{
  candidates: readonly string[];
  current: readonly string[];
  unable?: readonly string[];
  disabled?: boolean;
}>();

const chosen = defineModel<string[]>({ required: true });

const hintId = useId();
const choices = computed(() => pickerChoices(props.candidates, props.current));
const unableKeys = computed(
  () => new Set((props.unable ?? []).map((address) => address.toLowerCase())),
);

function reviewerOption(address: string): PickerOption {
  const option = personOption(address);
  if (!unableKeys.value.has(address.toLowerCase())) return option;
  const mark = CAN_NO_LONGER_REVIEW.toLowerCase();
  return option.detail
    ? { ...option, detail: `You, ${mark}`, chip: `${address} (you, ${mark})` }
    : { ...option, detail: CAN_NO_LONGER_REVIEW, chip: `${address} (${mark})` };
}

const groups = computed(() => [{ options: choices.value.map(reviewerOption) }]);

const spellings = computed(
  () => new Map(choices.value.map((address) => [address.toLowerCase(), address])),
);
const chosenAsOffered = computed(() => [
  ...new Set(chosen.value.map((address) => spellings.value.get(address.toLowerCase()) ?? address)),
]);
</script>

<template>
  <div class="reviewer-picker">
    <SearchPicker
      multiple
      :model-value="chosenAsOffered"
      :groups="groups"
      :finds="findsPerson"
      :cap="PEOPLE_CAP"
      :disabled="disabled"
      :described-by="hintId"
      label="Reviewers"
      placeholder="Type an address…"
      testid="reviewer-picker"
      @update:model-value="chosen = $event as string[]"
    />
    <p :id="hintId" class="reviewer-picker-hint">{{ PICKER_HINT }}</p>
  </div>
</template>

<style scoped>
.reviewer-picker {
  min-width: 0;
}

.reviewer-picker-hint {
  margin: var(--space-2) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
