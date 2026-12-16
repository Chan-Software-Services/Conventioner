<script setup lang="ts">
/**
 * Deleting your own account, said out loud first (T874 trial).
 *
 * It names the address being deleted and says the deletion cannot be undone. Confirmed, `POST
 * /delete-user` removes the account and the person is signed out to `/login`. Refused with a 409,
 * because they still own an organization or are the Owner of a market, the same dialog turns to say
 * which, linking each to where it is dealt with, and nothing was deleted. The refusal names markets
 * by name alone, so each is looked up in the markets the person can read (`linkOwnedMarkets`).
 *
 * A refusal can list as many markets as the person owns, so it scrolls its body with the title and
 * Close pinned, as a long dialog does ([dialogs](docs/implementation/conventions/dialogs.md)); the
 * question is short and scrolls as a window.
 *
 * Destructive, so it opens on Cancel (`AppDialog`). The write belongs to the dialog's opening
 * (ADR 0032): once it is sent the dialog holds, and a closed and reopened dialog starts over.
 */
import { ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import { api, getApiErrorStatus } from '@/utils/api';
import {
  linkOwnedMarkets,
  readDeleteRefusal,
  type DeleteRefusal,
  type OwnedMarket,
} from '@/utils/accountDeletion';
import { fetchMarkets, marketPath } from '@/utils/market';
import { signOut } from '@/utils/sessionEnded';
import { Refusal } from '@/utils/useSubmit';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const props = defineProps<{ open: boolean; email: string }>();
const emit = defineEmits<{ close: [] }>();

const router = useRouter();

/** What the 409 said stands in the way, with the markets' ids once they are looked up. */
const refusal = ref<{ organizations: string[]; markets: OwnedMarket[] } | null>(null);

watch(
  () => props.open,
  (open) => {
    if (open) refusal.value = null;
  },
);

const deletion = useDialogSubmit({
  opening: () => (props.open ? props.email : null),
  failure: 'Could not delete your account. Try again.',
  says: 'self',
});
const { sentence: failureSentence, sending } = deletion;

/** The markets the refusal names, linked where the list can say which is which. */
async function ownedMarketsOf(names: DeleteRefusal['markets']): Promise<OwnedMarket[]> {
  if (!names.length) return [];
  try {
    return linkOwnedMarkets(names, await fetchMarkets());
  } catch {
    return names.map((name) => ({ name, id: null }));
  }
}

async function confirm() {
  await deletion.submit(
    async () => {
      try {
        await api.post('/delete-user', { email: props.email });
      } catch (error) {
        if (getApiErrorStatus(error) !== 409) throw error;
        const named = readDeleteRefusal(
          (error as { response?: { data?: unknown } }).response?.data,
        );
        refusal.value = {
          organizations: named.organizations,
          markets: await ownedMarketsOf(named.markets),
        };
        // Said by the list below, not by a sentence.
        throw new Refusal('');
      }
    },
    {
      done: async () => {
        emit('close');
        await signOut(router);
      },
    },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="refusal ? 'Your account was not deleted' : 'Delete your account?'"
    testid="account-delete"
    :scroll="refusal ? 'body' : 'window'"
    destructive
    confirm-label="Delete account"
    :submission="deletion"
    @close="emit('close')"
    @submit="confirm"
  >
    <div data-testid="account-delete-dialog" class="delete-account">
      <template v-if="refusal">
        <div data-testid="account-delete-refused" class="delete-account-refused">
          <p class="delete-account-text">
            You still own the following, and each needs an owner. Nothing was deleted.
          </p>
          <section v-if="refusal.organizations.length" class="delete-account-group">
            <h3 class="delete-account-heading">Organizations you own</h3>
            <ul class="delete-account-list" data-testid="account-delete-refused-organizations">
              <li v-for="name in refusal.organizations" :key="name">{{ name }}</li>
            </ul>
            <p class="delete-account-text">
              Transfer ownership, or delete them, in
              <RouterLink to="/organizations" data-testid="account-delete-organizations-link"
                >Organizations</RouterLink
              >.
            </p>
          </section>
          <section v-if="refusal.markets.length" class="delete-account-group">
            <h3 class="delete-account-heading">Markets you are the Owner of</h3>
            <p class="delete-account-text">Transfer or delete each market first.</p>
            <ul class="delete-account-list" data-testid="account-delete-refused-markets">
              <li v-for="market in refusal.markets" :key="market.id ?? market.name">
                <span class="delete-account-name">{{ market.name }}</span>
                <RouterLink
                  v-if="market.id"
                  :to="marketPath(market.id)"
                  class="link-alone"
                  data-testid="account-delete-market-link"
                  >Open <span class="visually-hidden">{{ market.name }}</span></RouterLink
                >
              </li>
            </ul>
          </section>
        </div>
      </template>
      <template v-else>
        <p class="delete-account-text">
          This deletes the account of <strong><EmailAddress :words="email" /></strong>. It cannot be
          undone.
        </p>
        <p class="delete-account-text">
          You will be removed from every organization you belong to and signed out on every device.
        </p>
        <p
          v-if="failureSentence"
          class="delete-account-failure"
          role="alert"
          data-testid="account-delete-error"
        >
          {{ failureSentence }}
        </p>
      </template>
    </div>

    <template #actions>
      <button
        type="button"
        class="btn btn--secondary"
        data-testid="account-delete-cancel-button"
        :disabled="sending"
        @click="emit('close')"
      >
        {{ refusal ? 'Close' : 'Cancel' }}
      </button>
      <button
        v-if="!refusal"
        type="submit"
        class="btn btn--destructive"
        data-testid="account-delete-confirm"
        :disabled="sending"
      >
        {{ sending ? 'Deleting…' : 'Delete account' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.delete-account {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.delete-account-refused,
.delete-account-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.delete-account-text,
.delete-account-failure {
  margin: 0;
  color: var(--mm-black);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.delete-account-failure {
  color: var(--mm-red);
}

.delete-account-heading {
  margin: 0;
  color: var(--mm-black);
  font-size: var(--text-sm);
  font-weight: 600;
}

.delete-account-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--mm-black);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.delete-account-text a {
  color: var(--mm-text-link);
  text-decoration: underline;
}

/* A name has its own row, as tall as a target; a market's link is one short word beside it, so a
   long name wraps as text and the link's halo stays on its word. */
.delete-account-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--target-min);
}

.delete-account-name {
  min-width: 0;
}

.delete-account-list .link-alone {
  flex: none;
  justify-content: flex-end;
  min-width: var(--target-min);
  text-decoration: underline;
}
</style>
