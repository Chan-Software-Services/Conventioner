<script setup lang="ts">
import { computed, ref } from 'vue';
import ChoiceField from '@/components/ChoiceField.vue';
import type { PickerGroup, PickerOption } from '@/components/SearchPicker.vue';
import { IGNORE_VALUE } from '@/utils/valueFixes';

const IGNORE: PickerOption[] = [{ value: IGNORE_VALUE, label: 'Ignore this value' }];

export interface ValueFix {
  target: string;
  value: string;
  rows?: number;
  offered: string[];
  decidedBy?: string;
}

const props = withDefaults(
  defineProps<{
    entries: ValueFix[];
    resolutionFor: (target: string, value: string) => string;
    labelFor?: (target: string, choice: string) => string;
    against?: string;
    testid?: string;
    decided?: boolean;
  }>(),
  {
    labelFor: (_target: string, choice: string) => choice,
    against: 'your market',
    testid: 'import',
    decided: false,
  },
);
const emit = defineEmits<{ resolve: [target: string, value: string, choice: string] }>();

const FIRST_DECIDED = 6;
const expanded = ref(false);
const shown = computed(() =>
  props.decided && !expanded.value ? props.entries.slice(0, FIRST_DECIDED) : props.entries,
);

const decidedTitle = computed(() => {
  const count = props.entries.length;
  const values = `${count} value${count === 1 ? '' : 's'}`;
  const by = new Set(props.entries.map((entry) => entry.decidedBy));
  const [only] = by;
  if (by.size === 1 && only) return `${values} ${only}`;
  const theirs = props.entries.filter((entry) => entry.decidedBy).length;
  if (theirs === 0) return `${values} already decided`;
  return `${values} already decided, ${theirs} when your form was started`;
});

const choiceLists = new Map<string, PickerGroup[]>();
function choicesFor({ target, offered }: ValueFix): PickerGroup[] {
  const key = JSON.stringify([target, offered]);
  let choices = choiceLists.get(key);
  if (!choices) {
    choices = [
      { options: offered.map((value) => ({ value, label: props.labelFor(target, value) })) },
    ];
    choiceLists.set(key, choices);
  }
  return choices;
}
</script>

<template>
  <div
    class="ledger-fixes"
    :class="{ 'ledger-fixes--decided': decided }"
    :data-testid="`${testid}-value-fixes`"
  >
    <p v-if="decided" class="ledger-fixes-title" :data-testid="`${testid}-title`">
      {{ decidedTitle }} - change any that are wrong
    </p>
    <p v-else class="ledger-fixes-title">
      {{ entries.length }} value{{ entries.length === 1 ? '' : 's' }} did not match
      {{ against }}
    </p>
    <div v-for="entry in shown" :key="`${entry.target}-${entry.value}`" class="ledger-fix">
      <code :data-testid="`${testid}-unmatched-value`">{{ entry.value }}</code>
      <span class="ledger-fix-rows"
        ><template v-if="entry.rows !== undefined"
          >{{ entry.rows }} row{{ entry.rows === 1 ? '' : 's' }}</template
        ></span
      >
      <ChoiceField
        :model-value="props.resolutionFor(entry.target, entry.value)"
        :groups="choicesFor(entry)"
        :leads="IGNORE"
        :whole-count="entry.offered.length"
        :label="`What ${entry.value} means`"
        :name="`${testid}-fix-${entry.target}-${entry.value}`"
        :testid="`${testid}-fix-${entry.value}`"
        placeholder="Choose…"
        hide-label
        writes
        @update:model-value="emit('resolve', entry.target, entry.value, $event)"
      />
    </div>
    <button
      v-if="decided && entries.length > FIRST_DECIDED"
      type="button"
      class="btn btn--compact btn--secondary ledger-fixes-more"
      :data-testid="`${testid}-show-all`"
      @click="expanded = !expanded"
    >
      {{ expanded ? 'Show fewer' : `Show all ${entries.length}` }}
    </button>
  </div>
</template>

<style scoped>
.ledger-fixes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(9rem, 14rem);
  align-items: center;
  gap: var(--space-1) var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-2);
  border: 1px solid var(--mm-red);
  border-radius: var(--radius-control);
  background: var(--mm-chip-destructive);
}

.ledger-fixes-title,
.ledger-fixes-more {
  grid-column: 1 / -1;
}

.ledger-fixes-title {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-red-on-tint);
}

.ledger-fixes-more {
  justify-self: start;
  margin-top: var(--space-1);
}

.ledger-fixes--decided {
  border-color: var(--mm-border);
  background: var(--mm-beige);
}

.ledger-fixes--decided .ledger-fixes-title {
  color: var(--mm-text-muted-on-beige);
}

.ledger-fixes--decided .ledger-fix code {
  background: var(--mm-white);
}

.ledger-fix {
  display: contents;
}

.ledger-fix code {
  justify-self: start;
  overflow-wrap: anywhere;
  padding: var(--space-hairline) var(--space-1);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
  font-size: var(--text-xs);
}

.ledger-fix-rows {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  white-space: nowrap;
}
</style>
