<script setup lang="ts">
import { computed } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import { answerLeaveQuestion, leaveQuestion } from '@/utils/useUnsavedWork';

const open = computed(() => leaveQuestion.value !== null);
</script>

<template>
  <AppDialog
    :open="open"
    title="Leave without saving?"
    testid="unsaved-work"
    confirm-label="Leave"
    cancel-label="Stay"
    destructive
    @close="answerLeaveQuestion(false)"
    @submit="answerLeaveQuestion(true)"
  >
    <p class="unsaved-work-text" data-testid="unsaved-work-sentence">
      {{ leaveQuestion?.sentence }}
    </p>
  </AppDialog>
</template>

<style scoped>
.unsaved-work-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
