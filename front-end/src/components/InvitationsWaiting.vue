<script setup lang="ts" generic="Role extends string">
import { nextTick, ref, watch } from 'vue';
import type { Invitation, SentInvitation } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ListFrame from '@/components/ListFrame.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import { invitedAs, type InvitationSend } from '@/utils/invitations';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { INVITATIONS_READ_FAILED, type InvitationsWaiting } from '@/utils/useInvitationsWaiting';

const props = defineProps<{
  waiting: InvitationsWaiting<Role>;
  kind: Invitation['kind'];
  mayWithdraw: (invitation: SentInvitation<Role>) => boolean;
  open: boolean;
  testid: string;
  focusWhenNoneLeft?: HTMLElement | null;
}>();

const emit = defineEmits<{
  withdrawn: [];
}>();

const { key, rows, failed, words, retry } = props.waiting;

const INVITATION = { one: 'invitation', many: 'invitations' };
const finds = (invitation: SentInvitation<Role>, typed: string) =>
  invitation.email.includes(typed.toLowerCase());
const keyOf = (invitation: SentInvitation<Role>) => invitation.id;

const list = ref<HTMLElement | null>(null);

watch(
  rows,
  () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return;
    if (!list.value?.closest('[role="dialog"]')?.contains(active)) return;
    active.scrollIntoView?.({ block: 'nearest' });
  },
  { flush: 'post' },
);

const withdrawing = ref<(InvitationSend & { email: string }) | null>(null);
const withdrawal = useDialogSubmit({
  opening: () => (props.open ? withdrawing.value : null),
  failure: 'The invitation was not withdrawn.',
});
watch([() => props.open, key], () => (withdrawing.value = null));

let askedBy: Element | null = null;

function ask(invitation: SentInvitation<Role>, press: Event) {
  const { id, sentAt, email } = invitation;
  askedBy = press.currentTarget as Element;
  withdrawing.value = { id, sentAt, email };
}

async function cancel() {
  const gone = !!askedBy && !askedBy.isConnected;
  withdrawing.value = null;
  if (gone) await focusTheList();
}

async function focusTheList() {
  await nextTick();
  (list.value ?? props.focusWhenNoneLeft)?.focus();
}

async function withdraw() {
  const target = withdrawing.value;
  const on = key.value;
  if (!on || !target) return;
  await withdrawal.submit((isCurrent) => props.waiting.withdraw(on, target, isCurrent), {
    done: async () => {
      withdrawing.value = null;
      emit('withdrawn');
      await focusTheList();
    },
  });
}
</script>

<template>
  <ReadFailed
    v-if="failed"
    :name="`${testid}-invited`"
    :message="INVITATIONS_READ_FAILED"
    @retry="retry"
  />
  <template v-if="rows.length">
    <h3
      :id="`${testid}-invited-heading`"
      class="invited-heading"
      :data-testid="`${testid}-invited-heading`"
    >
      Invited
    </h3>
    <div
      ref="list"
      class="invited-list"
      role="group"
      :aria-labelledby="`${testid}-invited-heading`"
      tabindex="-1"
      :data-testid="`${testid}-invited`"
    >
      <ListFrame
        v-model:words="words"
        :items="rows"
        :finds="finds"
        :itemKey="keyOf"
        :noun="INVITATION"
        findLabel="Find in invited"
        :testid="`${testid}-invited-list`"
      >
        <template #row="{ item: invitation }">
          <div class="invited-card" :data-testid="`${testid}-invited-row`">
            <div class="invited-who">
              <span class="invited-email"><EmailAddress :words="invitation.email" /></span>
              <span class="invited-as" :data-testid="`${testid}-invited-as`">
                {{ invitedAs(kind, invitation) }}
              </span>
            </div>
            <button
              v-if="mayWithdraw(invitation)"
              type="button"
              class="btn btn--secondary btn--destructive"
              :data-testid="`${testid}-invited-withdraw`"
              @click="ask(invitation, $event)"
            >
              Withdraw<span class="visually-hidden"> {{ invitation.email }}</span>
            </button>
          </div>
        </template>
      </ListFrame>
    </div>
  </template>

  <Teleport to="body">
    <AppDialog
      :open="open && !!withdrawing"
      :title="`Withdraw the invitation to ${withdrawing?.email ?? ''}?`"
      :testid="`${testid}-withdraw`"
      destructive
      confirm-label="Withdraw"
      :submission="withdrawal"
      @close="cancel"
      @submit="withdraw"
    >
      <p class="confirm-text" :data-testid="`${testid}-withdraw-consequence`">
        They can no longer accept it.
      </p>
    </AppDialog>
  </Teleport>
</template>

<style scoped>
.invited-heading {
  margin: 0 0 var(--space-3);
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.invited-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.invited-list :deep(.list-frame__rows) {
  gap: var(--space-2);
}

.invited-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
}

.invited-who {
  flex: 1;
  min-width: min(100%, 12rem);
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
}

.invited-email {
  flex: none;
  min-width: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

@media (width <= 640px) {
  .invited-who {
    flex-basis: 100%;
  }
}

.invited-as {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.confirm-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
