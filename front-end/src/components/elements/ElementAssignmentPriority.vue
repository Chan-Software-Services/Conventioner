<script setup lang="ts">
import { toRef, computed, watch } from 'vue';
import draggable from 'vuedraggable';
import {
  ALL_OTHERS,
  BUILT_IN_PRIORITY_TARGETS,
  PriorityDirection,
  type FormField,
  type PriorityObject,
  type SetupObject,
} from '@/assets/types/datatypes';
import ChoiceField from '@/components/ChoiceField.vue';
import type { PickerGroup } from '@/components/SearchPicker.vue';
import IconAddRound from '../icons/IconAddRound.vue';
import IconClickDrag from '../icons/IconClickDrag.vue';
import IconCloseRound from '../icons/IconCloseRound.vue';

const props = defineProps<{
  setupObject: SetupObject;
  formFields?: FormField[];
  readonly?: boolean;
}>();
const emit = defineEmits(['update:setupObject']);

const setupObject = toRef(props, 'setupObject');
const priorityObjects = toRef(setupObject.value, 'priority');

watch(
  () => setupObject.value.priority,
  () => {
    emit('update:setupObject', setupObject.value);
  },
  { deep: true },
);

const ARRANGED_FIELD_TYPES = ['select', 'multi_select'];
const MAGNITUDE_FIELD_TYPES = ['number', 'date', 'checkbox'];

type PriorityTarget = {
  key: string;
  label: string;
  kind: 'arranged' | 'magnitude';
  options: string[];
  ascendingLabel: string;
  descendingLabel: string;
  group: string;
};

const DIRECTION_LABELS: Record<string, { ascending: string; descending: string }> = {
  number: { ascending: 'Lowest first', descending: 'Highest first' },
  date: { ascending: 'Earliest first', descending: 'Latest first' },
  checkbox: { ascending: 'Ticked first', descending: 'Unticked first' },
};

const fieldTargets = computed<PriorityTarget[]>(() =>
  (props.formFields ?? [])
    .filter(
      (field) =>
        ARRANGED_FIELD_TYPES.includes(field.type) || MAGNITUDE_FIELD_TYPES.includes(field.type),
    )
    .map((field) => ({
      key: field.key,
      label: field.label,
      kind: ARRANGED_FIELD_TYPES.includes(field.type) ? 'arranged' : 'magnitude',
      options: field.options ?? [],
      ascendingLabel: DIRECTION_LABELS[field.type]?.ascending ?? 'Ascending',
      descendingLabel: DIRECTION_LABELS[field.type]?.descending ?? 'Descending',
      group: 'Your questions',
    })),
);

const builtInTargets = computed<PriorityTarget[]>(() =>
  BUILT_IN_PRIORITY_TARGETS.map((target) => ({
    key: target.key,
    label: target.label,
    kind: target.kind,
    options: 'options' in target ? (target.options ?? []) : [],
    ascendingLabel: 'ascendingLabel' in target ? (target.ascendingLabel ?? '') : 'Ascending',
    descendingLabel: 'descendingLabel' in target ? (target.descendingLabel ?? '') : 'Descending',
    group: 'About the application',
  })),
);

const targetableFields = computed<PriorityTarget[]>(() => [
  ...fieldTargets.value,
  ...builtInTargets.value,
]);

const fieldFor = (target: string | null): PriorityTarget | undefined =>
  targetableFields.value.find((field) => field.key === target);

const labelFor = (target: string | null): string => fieldFor(target)?.label ?? '';

const isArranged = (rule: PriorityObject): boolean => fieldFor(rule.target)?.kind === 'arranged';
const isMagnitude = (rule: PriorityObject): boolean => fieldFor(rule.target)?.kind === 'magnitude';

const unplacedOptions = (rule: PriorityObject): string[] => {
  const field = fieldFor(rule.target);
  if (!field) return [];
  const remaining = field.options.filter((option) => !rule.ordering.includes(option));
  return rule.ordering.includes(ALL_OTHERS) ? remaining : [ALL_OTHERS, ...remaining];
};

const targetGroups = computed<PickerGroup[]>(() =>
  [
    { label: 'Your questions', targets: fieldTargets.value },
    { label: 'About the application', targets: builtInTargets.value },
  ].map(({ label, targets }) => ({
    label,
    options: targets.map((target) => ({ value: target.key, label: target.label })),
  })),
);

const unplacedGroups = (rule: PriorityObject): PickerGroup[] => [
  { options: unplacedOptions(rule).map((option) => ({ value: option, label: option })) },
];

const wholeAnswerCount = (rule: PriorityObject): number =>
  (fieldFor(rule.target)?.options.length ?? 0) + 1;

const targetDefault = 'Select a question';
const optionDefault = 'Add an answer';

const nextRuleId = () =>
  priorityObjects.value.reduce((highest, rule) => Math.max(highest, rule.id), 0) + 1;

const addPriorityRow = () => {
  priorityObjects.value.push({ id: nextRuleId(), target: null, ordering: [], direction: null });
};

const removePriorityRow = (index: number) => {
  priorityObjects.value.splice(index, 1);
};

const setTarget = (index: number, target: string) => {
  const rule = priorityObjects.value[index];
  if (!target || target === rule.target) return;
  rule.target = target;
  rule.ordering = [];
  rule.direction = isMagnitude(rule) ? PriorityDirection.Ascending : null;
};

const addOrderingItem = (index: number, value: string) => {
  if (!value) return;
  priorityObjects.value[index].ordering.push(value);
};

const removeOrderingItem = (parentIndex: number, childIndex: number) => {
  priorityObjects.value[parentIndex].ordering.splice(childIndex, 1);
};

const dragOptions = computed(() => ({
  group: 'rows',
  disabled: props.readonly,
  ghostClass: 'sortable-chosen',
  chosenClass: 'sortable-ghost',
  dragClass: 'sortable-ghost',
  handle: '.rule-handle',
  forceFallback: false,
  fallbackOnBody: false,
}));
</script>

<template>
  <div class="priority" :class="{ 'priority--record': readonly }">
    <div class="column-titles row-container">
      <h3>Priority</h3>
      <h3>Question</h3>
      <h3>Answers, best first</h3>
      <h3 v-if="!readonly" aria-hidden="true"></h3>
    </div>
    <div class="rows">
      <p
        v-if="readonly && priorityObjects.length === 0"
        class="empty-hint"
        data-testid="priority-none-set"
      >
        No priority rules were set for this market.
      </p>
      <p v-else-if="!readonly && fieldTargets.length === 0" class="empty-hint">
        Priority rules order vendors by an answer on your application form. Add a question with a
        fixed set of answers, such as a dropdown or a multi-select, and it will appear here. You can
        always order by when the application arrived.
      </p>
      <draggable class="priority-rows" v-model="priorityObjects" item-key="id" v-bind="dragOptions">
        <template #item="{ element, index: parentIndex }">
          <div class="priority-row row-container" :key="element.id" data-testid="priority-rule-row">
            <div class="cell cell--rank">
              <span v-if="!readonly" class="drag-handle rule-handle" aria-hidden="true"
                ><IconClickDrag class="drag-handle__icon"
              /></span>
              <span class="rank">{{ parentIndex + 1 }}</span>
            </div>
            <div class="cell">
              <ChoiceField
                :model-value="priorityObjects[parentIndex].target ?? ''"
                :groups="targetGroups"
                :label="`Rule ${parentIndex + 1}: what it orders by`"
                hide-label
                :placeholder="
                  fieldFor(priorityObjects[parentIndex].target) ? undefined : targetDefault
                "
                testid="priority-target-select"
                writes
                :disabled="readonly"
                @update:model-value="setTarget(parentIndex, $event)"
              />
            </div>
            <div class="cell cell--answers">
              <select
                v-if="isMagnitude(priorityObjects[parentIndex])"
                class="field field--select"
                :aria-label="`Rule ${parentIndex + 1}: which end comes first`"
                data-testid="priority-direction-select"
                :disabled="readonly"
                v-model="priorityObjects[parentIndex].direction"
              >
                <option :value="PriorityDirection.Ascending">
                  {{ fieldFor(priorityObjects[parentIndex].target)?.ascendingLabel }}
                </option>
                <option :value="PriorityDirection.Descending">
                  {{ fieldFor(priorityObjects[parentIndex].target)?.descendingLabel }}
                </option>
              </select>
              <template v-else-if="isArranged(priorityObjects[parentIndex])">
                <draggable
                  v-show="priorityObjects[parentIndex].ordering.length"
                  tag="ol"
                  class="answers"
                  v-model="priorityObjects[parentIndex].ordering"
                  item-key="element"
                  handle=".answer-handle"
                  :group="`sorting-${parentIndex}`"
                  :disabled="readonly"
                  ghostClass="sortable-chosen"
                  chosenClass="sorting-ghost"
                  dragClass="sorting-ghost"
                >
                  <template #item="{ element: answer, index: childIndex }">
                    <li class="answer" data-testid="priority-ordering-row">
                      <span
                        v-if="!readonly"
                        class="drag-handle answer-handle"
                        aria-hidden="true"
                        data-testid="priority-ordering-handle"
                        ><IconClickDrag class="drag-handle__icon"
                      /></span>
                      <span class="answer-rank" data-testid="priority-ordering-rank">{{
                        childIndex + 1
                      }}</span>
                      <span class="answer-text" data-testid="priority-ordering-answer">{{
                        answer
                      }}</span>
                      <button
                        v-if="!readonly"
                        type="button"
                        class="remove-button remove-button--answer"
                        :aria-label="`Remove ${answer} from rule ${parentIndex + 1}`"
                        data-testid="priority-ordering-remove"
                        @click="removeOrderingItem(parentIndex, childIndex)"
                      >
                        <IconCloseRound />
                      </button>
                    </li>
                  </template>
                </draggable>
                <ChoiceField
                  v-if="!readonly && unplacedOptions(priorityObjects[parentIndex]).length"
                  model-value=""
                  :groups="unplacedGroups(priorityObjects[parentIndex])"
                  :label="`Rule ${parentIndex + 1}: add an answer`"
                  hide-label
                  :placeholder="optionDefault"
                  testid="priority-ordering-add"
                  :whole-count="wholeAnswerCount(priorityObjects[parentIndex])"
                  adds
                  @update:model-value="addOrderingItem(parentIndex, $event)"
                />
                <p
                  class="ordering-hint"
                  data-testid="priority-ordering-hint"
                  v-if="!readonly && priorityObjects[parentIndex].ordering.length === 0"
                >
                  Add the answers to &ldquo;{{
                    labelFor(priorityObjects[parentIndex].target)
                  }}&rdquo; in the order you want them assigned. Anything you leave out sorts last,
                  or where you put &ldquo;{{ ALL_OTHERS }}&rdquo;. An applicant who chose several is
                  assigned by their best; one who answered nothing sorts behind everyone who did.
                </p>
              </template>
            </div>
            <div v-if="!readonly" class="cell cell--remove">
              <button
                type="button"
                class="remove-button"
                :aria-label="`Remove rule ${parentIndex + 1}`"
                data-testid="priority-rule-remove"
                @click="removePriorityRow(parentIndex)"
              >
                <IconCloseRound />
              </button>
            </div>
          </div>
        </template>
      </draggable>
      <button
        v-if="!readonly"
        type="button"
        class="add-row"
        data-testid="priority-add-rule"
        @click="addPriorityRow"
      >
        <IconAddRound class="add-row__icon" />
        Add a rule
      </button>
    </div>
  </div>
</template>

<style scoped>
.priority {
  --priority-columns: 4rem minmax(0, 6fr) minmax(0, 5fr) 3rem;
  display: flex;
  flex-direction: column;
  width: 100%;
}

.priority--record {
  --priority-columns: 4rem minmax(0, 6fr) minmax(0, 5fr);
}

.column-titles {
  display: grid;
  grid-template-columns: var(--priority-columns);
}

.column-titles h3 {
  margin: 0;
  padding: 0 var(--space-3);
  text-align: left;
}

.rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
}

.priority-rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.priority-row {
  display: grid;
  grid-template-columns: var(--priority-columns);
  text-align: left;
}

.cell {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-3);
  border-right: 1px solid var(--mm-border);
}

.cell:last-child {
  border-right: none;
}

.cell--rank,
.cell--remove {
  flex-direction: row;
  align-items: flex-start;
}

.cell--remove {
  justify-content: center;
  padding-inline: var(--space-1);
}

.rank {
  display: inline-flex;
  align-items: center;
  height: 36px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  font-variant-numeric: tabular-nums;
}

.rule-handle,
.answer-handle {
  align-self: stretch;
  max-height: 36px;
}

.answers {
  display: flex;
  flex-direction: column;
  margin: 0 calc(-1 * var(--space-2));
  padding: 0;
  list-style: none;
}

.answer {
  display: grid;
  grid-template-columns: [handle] auto [rank] 1.5rem [answer] minmax(0, 1fr) [remove] auto;
  align-items: center;
  min-height: 32px;
  padding-inline: var(--space-2);
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.answer:hover {
  background: var(--mm-beige);
}

.answer-handle {
  grid-column: handle;
}

.answer-rank {
  grid-column: rank;
  font-variant-numeric: tabular-nums;
}

.answer-text {
  grid-column: answer;
  overflow-wrap: anywhere;
}

.ordering-hint,
.empty-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.add-row {
  align-self: flex-start;
}

.remove-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: none;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-black);
  cursor: pointer;
}

.remove-button svg {
  width: 20px;
  height: 20px;
}

.remove-button--answer {
  grid-column: remove;
  width: var(--space-6);
  height: var(--space-6);
  color: var(--mm-text-muted);
}

.remove-button--answer svg {
  width: 14px;
  height: 14px;
}

.remove-button:hover {
  color: var(--mm-black);
  background: var(--mm-beige);
}

.sortable-ghost {
  opacity: 0.7;
}

.sorting-ghost {
  opacity: 0.8;
}

.sortable-chosen {
  visibility: hidden;
}
</style>
