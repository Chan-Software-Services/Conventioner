<script setup lang="ts">
import type { AnswerRow } from '@/utils/essentialFields';
import AnswerValue from '@/components/AnswerValue.vue';

defineProps<{
  leading: AnswerRow[];
  rest: AnswerRow[];
  testid: string;
}>();

const restOpen = defineModel<boolean>('restOpen', { default: false });

defineSlots<{
  note?(props: { answer: AnswerRow }): unknown;
}>();
</script>

<template>
  <div v-if="leading.length || rest.length" class="application-answers">
    <dl v-if="leading.length" class="answers" :data-testid="`${testid}-leading`">
      <template v-for="answer in leading" :key="answer.key">
        <dt>{{ answer.label }}</dt>
        <dd :data-testid="`${testid}-answer-${answer.key}`">
          <AnswerValue :value="answer.value" />
          <slot name="note" :answer="answer" />
        </dd>
      </template>
    </dl>

    <details
      v-if="leading.length && rest.length"
      class="answers-rest"
      :open="restOpen"
      :data-testid="`${testid}-rest`"
      @toggle="restOpen = ($event.target as HTMLDetailsElement).open"
    >
      <summary :data-testid="`${testid}-rest-summary`">
        {{ rest.length }} more {{ rest.length === 1 ? 'answer' : 'answers' }}
      </summary>
      <dl class="answers">
        <template v-for="answer in rest" :key="answer.key">
          <dt>{{ answer.label }}</dt>
          <dd :data-testid="`${testid}-answer-${answer.key}`">
            <AnswerValue :value="answer.value" />
            <slot name="note" :answer="answer" />
          </dd>
        </template>
      </dl>
    </details>

    <dl v-else-if="!leading.length" class="answers" :data-testid="`${testid}-answers`">
      <template v-for="answer in rest" :key="answer.key">
        <dt>{{ answer.label }}</dt>
        <dd :data-testid="`${testid}-answer-${answer.key}`">
          <AnswerValue :value="answer.value" />
          <slot name="note" :answer="answer" />
        </dd>
      </template>
    </dl>
  </div>
</template>

<style scoped>
.application-answers {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.answers {
  display: grid;
  grid-template-columns: minmax(0, 13rem) minmax(0, 1fr);
  gap: var(--space-2) var(--space-4);
  margin: 0;
  font-size: var(--text-sm);
}

.answers dt {
  color: var(--mm-text-muted-on-beige);
  overflow-wrap: anywhere;
}

.answers dd {
  margin: 0;
  color: var(--mm-black);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.answers-rest {
  border-top: 1px solid var(--mm-border);
  padding-top: var(--space-3);
}

.answers-rest summary {
  font-size: var(--text-sm);
  color: var(--mm-text-muted-on-beige);
  cursor: pointer;
  list-style: none;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--target-min);
  width: fit-content;
}

.answers-rest summary::-webkit-details-marker {
  display: none;
}

.answers-rest summary::before {
  content: '▸';
  font-size: var(--text-xs);
  transition: transform 0.12s ease;
}

.answers-rest[open] summary::before {
  transform: rotate(90deg);
}

.answers-rest summary:hover {
  color: var(--mm-black);
}

.answers-rest .answers {
  margin-top: var(--space-3);
}

@media (max-width: 640px) {
  .answers {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-hairline) 0;
  }

  .answers dd {
    margin-bottom: var(--space-3);
  }
}
</style>
