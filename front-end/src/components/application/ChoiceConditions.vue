<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AnswerCondition, RejectionQuestion } from '@/assets/types/datatypes';
import ChoiceField, { COMBOBOX_CAP, COMBOBOX_PAST, labelHolds } from '@/components/ChoiceField.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import { brokenCondition, goneAnswers } from '@/utils/choiceConditions';

const props = defineProps<{
  questions: RejectionQuestion[];
  conditions: AnswerCondition[];
  fixed: boolean;
  testid: string;
  noun: string;
  before?: string;
  after: string;
  unticked: string;
  owner?: string;
  rejects?: boolean;
}>();

const emit = defineEmits<{ 'update:conditions': [conditions: AnswerCondition[]] }>();

const byKey = computed(() => new Map(props.questions.map((q) => [q.key, q])));
const questionOf = (condition: AnswerCondition): RejectionQuestion =>
  byKey.value.get(condition.key) ?? {
    key: condition.key,
    label: 'A question no longer on the form',
    answers: [],
  };
function answersOf(condition: AnswerCondition) {
  const offered = questionOf(condition).answers;
  const gone = goneAnswers(props.questions, condition).map((value) => ({
    value,
    label: value,
    gone: true,
  }));
  return [...offered.map((answer) => ({ ...answer, gone: false })), ...gone];
}
const answerGroups = computed(
  () => new Map(props.questions.map((q) => [q.key, [{ options: q.answers }]])),
);
const isLong = (condition: AnswerCondition) => questionOf(condition).answers.length > COMBOBOX_PAST;
function chipsOf(condition: AnswerCondition): { value: string; words: string }[] {
  const labels = new Map(
    questionOf(condition).answers.map((answer) => [answer.value, answer.label]),
  );
  return condition.answers.map((value) => ({ value, words: labels.get(value) ?? value }));
}
const answersLabel = (condition: AnswerCondition) =>
  `Answers to ${questionOf(condition).label}${props.owner ? ` ${props.owner}` : ''}`;
function goneLine(condition: AnswerCondition): string {
  const gone = goneAnswers(props.questions, condition);
  const words = gone.map((answer) => `"${answer}"`).join(', ');
  const chips = gone.length === 1 ? 'its chip' : 'their chips';
  return `The form no longer offers ${words}. Remove ${chips}, or remove this ${props.noun}.`;
}
const unused = computed(() =>
  props.questions.filter((q) => !props.conditions.some((condition) => condition.key === q.key)),
);
const unusedGroups = computed(() => [
  { options: unused.value.map((q) => ({ value: q.key, label: q.label })) },
]);
const chosen = ref('');

function add() {
  if (!chosen.value) return;
  emit('update:conditions', [...props.conditions, { key: chosen.value, answers: [] }]);
  chosen.value = '';
}

function remove(key: string) {
  emit(
    'update:conditions',
    props.conditions.filter((condition) => condition.key !== key),
  );
}

function setAnswers(key: string, answers: string[]) {
  emit(
    'update:conditions',
    props.conditions.map((condition) => (condition.key === key ? { key, answers } : condition)),
  );
}

function toggle(condition: AnswerCondition, answer: string, meets: boolean) {
  setAnswers(
    condition.key,
    meets ? [...condition.answers, answer] : condition.answers.filter((value) => value !== answer),
  );
}
</script>

<template>
  <div class="conditions" :class="{ 'conditions--reject': rejects }">
    <div
      v-for="condition in conditions"
      :key="condition.key"
      class="condition"
      :class="{ broken: brokenCondition(questions, condition) }"
      :data-testid="`${testid}-rule-${condition.key}`"
    >
      <div class="condition-head">
        <span class="condition-question">
          {{ before }} <strong>{{ questionOf(condition).label }}</strong> {{ after }}
        </span>
        <button
          v-if="!fixed"
          type="button"
          class="btn btn--secondary btn--compact"
          :data-testid="`${testid}-rule-remove-${condition.key}`"
          @click="remove(condition.key)"
        >
          Remove<span class="visually-hidden">
            the {{ noun }} on {{ questionOf(condition).label }}{{ owner ? ` ${owner}` : '' }}</span
          >
        </button>
      </div>
      <div
        v-if="isLong(condition) && fixed"
        class="condition-fixed"
        :data-testid="`${testid}-answers-${condition.key}`"
      >
        <ul
          v-if="condition.answers.length"
          class="condition-chips"
          :aria-label="`${answersLabel(condition)}, chosen`"
          :data-testid="`${testid}-answers-${condition.key}-chips`"
        >
          <li
            v-for="chip in chipsOf(condition)"
            :key="chip.value"
            class="chip chip--neutral condition-chip"
            :data-testid="`${testid}-answers-${condition.key}-chip`"
          >
            {{ chip.words }}
          </li>
        </ul>
        <p v-else class="conditions-empty" :data-testid="`${testid}-answers-${condition.key}-none`">
          No answer chosen
        </p>
      </div>
      <SearchPicker
        v-else-if="isLong(condition)"
        multiple
        hide-label
        :model-value="condition.answers"
        :groups="answerGroups.get(condition.key) ?? []"
        :finds="labelHolds"
        :cap="COMBOBOX_CAP"
        :label="answersLabel(condition)"
        placeholder="Find an answer"
        :testid="`${testid}-answers-${condition.key}`"
        none-word="Nothing"
        @update:model-value="setAnswers(condition.key, $event as string[])"
      />
      <div v-else class="condition-answers">
        <label
          v-for="answer in answersOf(condition)"
          :key="answer.value"
          class="condition-answer"
          :class="{ meets: condition.answers.includes(answer.value), gone: answer.gone }"
          :data-testid="`${testid}-answer-${condition.key}-${answer.value}`"
        >
          <input
            type="checkbox"
            :checked="condition.answers.includes(answer.value)"
            :disabled="fixed"
            @change="toggle(condition, answer.value, ($event.target as HTMLInputElement).checked)"
          />
          <span>{{ answer.label }}</span>
        </label>
      </div>
      <p
        v-if="!byKey.has(condition.key)"
        class="condition-broken"
        :data-testid="`${testid}-broken-${condition.key}`"
      >
        The form no longer asks this question. Remove this {{ noun }}.
      </p>
      <p
        v-else-if="brokenCondition(questions, condition)"
        class="condition-broken"
        :data-testid="`${testid}-broken-${condition.key}`"
      >
        <template v-if="isLong(condition)">{{ goneLine(condition) }}</template>
        <template v-else>
          The form no longer offers an answer ticked here. Untick it, or remove this {{ noun }}.
        </template>
      </p>
      <p v-else-if="!fixed && !condition.answers.length" class="conditions-empty">
        {{ unticked }}
      </p>
    </div>

    <div v-if="!fixed && unused.length" class="condition-add">
      <span class="condition-add-label" aria-hidden="true">Add a {{ noun }} on</span>
      <ChoiceField
        v-model="chosen"
        class="condition-add-question"
        hide-label
        :label="`Add a ${noun} on`"
        :groups="unusedGroups"
        :whole-count="questions.length"
        placeholder="Choose a question"
        :testid="`${testid}-rule-question`"
        list-in-flow
      />
      <button
        type="button"
        class="btn btn--secondary"
        :disabled="!chosen"
        :data-testid="`${testid}-rule-add`"
        @click="add"
      >
        Add {{ noun }}<span v-if="owner" class="visually-hidden"> {{ owner }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.conditions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.conditions-empty {
  margin: 0;
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-muted);
}

.condition {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.condition.broken {
  border-color: var(--mm-red);
}

.condition-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.condition-question {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.condition-head .btn {
  margin-left: auto;
}

.condition-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.condition-chip {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.condition-answers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.condition-answer {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.condition-answer.meets {
  border-color: var(--mm-green);
}

.conditions--reject .condition-answer.meets {
  border-color: var(--mm-red);
}

.condition-answer.gone {
  border-style: dashed;
  border-color: var(--mm-red);
  color: var(--mm-red);
}

.condition-broken {
  margin: 0;
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-red);
}

.condition-add {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
}

.condition-add-question {
  flex: 1 1 12rem;
  min-width: 12rem;
  max-width: 24rem;
}

.condition-add-label {
  white-space: nowrap;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
