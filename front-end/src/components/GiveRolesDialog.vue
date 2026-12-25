<script setup lang="ts">
import { computed } from 'vue';

import AppDialog from '@/components/AppDialog.vue';
import { giveRoles, giveRolesQuestion } from '@/utils/discordRoles';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const props = defineProps<{
  open: boolean;
  marketId: string;
  roleName: string;
  serverName: string;
  assigned: number | null;
}>();

const emit = defineEmits<{ close: []; giving: []; given: []; refused: [] }>();

const submission = useDialogSubmit({
  opening: () => props.open,
  failure: 'The roles could not be given. Try again.',
});
const { sending } = submission;

const question = computed(() => giveRolesQuestion(props.roleName, props.assigned));

async function give(): Promise<void> {
  if (sending.value) return;
  emit('giving');
  await submission.submit(() => giveRoles(props.marketId), {
    done: () => emit('given'),
    refused: () => {
      emit('refused');
    },
  });
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Give roles"
    testid="give-roles"
    :confirm-label="sending ? 'Giving roles…' : 'Give roles'"
    :submission="submission"
    @close="emit('close')"
    @submit="give"
  >
    <div class="give-roles-body">
      <p class="give-roles-question">{{ question }}</p>
      <p class="give-roles-note">
        Conventioner gives it to each assigned vendor whose Discord username it finds in
        {{ serverName || 'the server' }}. It never takes a role away, so a vendor who has lost their
        seat keeps the role they have.
      </p>
    </div>
  </AppDialog>
</template>

<style scoped>
.give-roles-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.give-roles-question {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.give-roles-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}
</style>
