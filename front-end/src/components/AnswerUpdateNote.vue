<script setup lang="ts">
import { computed } from 'vue';
import type { AnswerUpdate } from '@/assets/types/datatypes';
import { CHANGED_SINCE, NOW_MATCHES, sameAnswer, updatedLine } from '@/utils/answerUpdates';
import { answerText } from '@/utils/essentialFields';

const props = defineProps<{
  update: AnswerUpdate | null | undefined;
  testid: string;
}>();

const line = computed(() =>
  props.update ? updatedLine(props.update, answerText(props.update.theyWrote)) : '',
);

const changed = computed(() =>
  props.update && sameAnswer(props.update.theyWrote, props.update.value)
    ? NOW_MATCHES
    : CHANGED_SINCE,
);
</script>

<template>
  <template v-if="update">
    <p class="answer-updated" :data-testid="`${testid}-updated`">{{ line }}</p>
    <p v-if="update.changedSince" class="answer-changed" :data-testid="`${testid}-changed`">
      {{ changed }}
    </p>
  </template>
</template>

<style scoped>
.answer-updated,
.answer-changed {
  margin: var(--space-hairline) 0 0;
  font-size: var(--text-xs);
  white-space: normal;
}

.answer-updated {
  color: var(--mm-text-muted-on-beige);
}

.answer-changed {
  color: var(--mm-black);
  font-weight: 600;
}
</style>
