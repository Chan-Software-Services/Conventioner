<script setup lang="ts">
import { useRouter } from 'vue-router';
import AppDialog from '@/components/AppDialog.vue';
import { signOutEverywhere } from '@/utils/sessionEnded';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const FAILED = 'Could not sign out everywhere. Try again.';

const router = useRouter();
const submission = useDialogSubmit({ opening: () => props.open, failure: FAILED });
const { sending } = submission;

async function confirm() {
  await submission.submit(
    async () => {
      if ((await signOutEverywhere(router)) === 'failed') throw new Error(FAILED);
    },
    { done: () => emit('close'), refused: () => FAILED },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Sign out everywhere?"
    testid="sign-out-everywhere"
    destructive
    :confirm-label="sending ? 'Signing out…' : 'Sign out everywhere'"
    :submission="submission"
    @close="emit('close')"
    @submit="confirm"
  >
    <p class="sign-out-everywhere-text">
      This signs out every device and browser, including this one, and disconnects every connected
      app.
    </p>
  </AppDialog>
</template>

<style scoped>
.sign-out-everywhere-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  text-wrap: balance;
}
</style>
