<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { answerLeaveQuestion, leaveQuestion } from '@/utils/useUnsavedWork';

const open = computed(() => leaveQuestion.value !== null);
const custom = computed(() => leaveQuestion.value?.custom ?? null);
const offersSave = computed(() => !!custom.value?.save);

const saving = useDialogSubmit({
  opening: () => leaveQuestion.value,
  failure: 'Your work was not saved.',
});

function onSubmit() {
  const asked = custom.value;
  if (!asked) return answerLeaveQuestion(true);
  const { save } = asked;
  if (!save) return;
  void saving.submit(() => save(), { done: () => answerLeaveQuestion(true) });
}

const dialog = ref<InstanceType<typeof AppDialog> | null>(null);

watch(leaveQuestion, async (asked, before) => {
  if (!asked || !before) return;
  await nextTick();
  await dialog.value?.focusInside();
});

watch(offersSave, async (offers) => {
  if (offers || !open.value) return;
  await nextTick();
  if (document.activeElement === document.body) await dialog.value?.focusInside();
});
</script>

<template>
  <AppDialog
    ref="dialog"
    :open="open"
    :title="custom?.title ?? 'Leave without saving?'"
    testid="unsaved-work"
    confirm-label="Leave"
    cancel-label="Stay"
    destructive
    :submission="saving"
    @close="answerLeaveQuestion(false)"
    @submit="onSubmit"
  >
    <p class="unsaved-work-text" data-testid="unsaved-work-sentence">
      <EmailAddress :words="leaveQuestion?.sentence ?? ''" />
    </p>
    <ScrollBox
      v-if="custom?.words !== undefined"
      class="unsaved-work-words"
      testid="unsaved-work-words-scroll"
    >
      <p class="unsaved-work-text unsaved-work-typed" data-testid="unsaved-work-words">
        {{ custom.words }}
      </p>
    </ScrollBox>
    <template v-if="custom" #actions>
      <button
        type="button"
        class="btn btn--secondary"
        data-testid="unsaved-work-cancel-button"
        :disabled="saving.sending.value"
        @click="answerLeaveQuestion(false)"
      >
        Stay
      </button>
      <button
        type="button"
        class="btn btn--destructive"
        data-testid="unsaved-work-drop-button"
        :disabled="saving.sending.value"
        @click="answerLeaveQuestion(true)"
      >
        {{ custom.dropLabel }}
      </button>
      <button
        v-if="offersSave"
        type="submit"
        class="btn btn--primary"
        data-testid="unsaved-work-submit-button"
        :disabled="saving.sending.value"
      >
        {{ saving.sending.value ? 'Saving…' : 'Save it' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.unsaved-work-text {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.unsaved-work-words {
  max-height: 30dvh;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.unsaved-work-typed {
  padding: var(--space-2) var(--space-3);
  white-space: pre-wrap;
}
</style>
