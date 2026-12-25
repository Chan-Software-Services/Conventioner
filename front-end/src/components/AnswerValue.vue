<script setup lang="ts">
import { computed } from 'vue';
import { answerSegments } from '@/utils/answerLinks';

const props = defineProps<{ value: string }>();

const segments = computed(() => answerSegments(props.value));
</script>

<template>
  <template v-for="(segment, index) in segments" :key="index">
    <a
      v-if="segment.href"
      :href="segment.href"
      target="_blank"
      rel="noopener noreferrer"
      class="answer-link"
      :class="{ 'answer-link--alone': segments.length === 1 }"
      data-testid="answer-link"
      >{{ segment.text }}</a
    >
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<style scoped>
.answer-link {
  color: var(--mm-text-link);
  text-decoration: underline;
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
}

@media (width <= 640px) {
  .answer-link--alone {
    display: inline-flex;
    align-items: center;
    min-height: var(--target-min);
  }
}
</style>
