<script setup lang="ts">
import EmailAddress from '@/components/EmailAddress.vue';
import { notEmailedLine, sentLine, type InviteSaid } from '@/utils/invitations';

defineProps<{
  sent: InviteSaid | null;
  testid: string;
}>();
</script>

<template>
  <div class="invite-said" aria-live="polite" :data-testid="`${testid}-said`">
    <p v-if="sent?.emailed" class="invite-sent" :data-testid="`${testid}-sent`">
      <EmailAddress :words="sentLine(sent.address)" />
    </p>
    <p v-else-if="sent" class="invite-not-emailed" :data-testid="`${testid}-not-emailed`">
      <EmailAddress :words="notEmailedLine(sent.address)" />
    </p>
  </div>
</template>

<style scoped>
.invite-said:empty {
  margin-top: calc(-1 * var(--space-2));
}

.invite-sent,
.invite-not-emailed {
  margin: 0;
  font-size: var(--text-xs);
}

.invite-sent {
  color: var(--mm-text-green);
}

.invite-not-emailed {
  color: var(--mm-text-yellow);
}
</style>
