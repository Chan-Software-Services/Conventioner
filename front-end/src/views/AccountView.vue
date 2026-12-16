<script setup lang="ts">
/**
 * Your account, `/account` (T874): who is signed in, the organizations they belong to and their
 * role in each, and the three things an account has of its own to do: sign out, change the
 * password, and delete it. The account menu's first entry, and the phone's sheet's, lead here.
 *
 * The address is the shell's own (`user`, from the session probe), as the app bar's is. The
 * organizations are read here, each with the role the server gives its reader.
 *
 * Delete account asks first, naming the address and saying it cannot be undone. An account that
 * owns an organization, or is a market's Owner, is refused by the server with a 409 naming them; the
 * dialog then says which stand in the way and where to go, and nothing was deleted. The refusal
 * names markets by name alone, so each is linked by the id the reader's own markets list gives it,
 * where the name settles which. Deleted, the browser is signed out and lands on sign in.
 */
import { computed, inject, nextTick, onMounted, ref, type Ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import type { Organization } from '@/assets/types/datatypes';
import { deleteAccount, ownedMarkets, ownershipRefusal, type OwnedMarket } from '@/utils/account';
import { getApiErrorMessage } from '@/utils/api';
import { fetchMarkets, marketPath } from '@/utils/market';
import { fetchOrganizations } from '@/utils/organizations';
import { getRoleDisplayName } from '@/utils/permissions';
import { signOut } from '@/utils/sessionEnded';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const CHANGE_PASSWORD = '/reset-password-request';

const router = useRouter();
const user = inject<Ref<string | null>>('user', ref(null));
const address = computed(() => user.value ?? '');

const organizations = ref<Organization[]>([]);
const loading = ref(true);
const errorMessage = ref('');

/** Read the organizations, the reader's role in each included: the first read, and Try again. */
async function read() {
  loading.value = true;
  errorMessage.value = '';
  try {
    organizations.value = await fetchOrganizations();
  } catch (error) {
    organizations.value = [];
    errorMessage.value = getApiErrorMessage(error, 'Your organizations could not be loaded.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void read();
});

/** An owner's role is the informational chip; an admin's and a member's the positive one. */
function roleChip(org: Organization): string {
  return org.userRole === 'owner' ? 'chip--informational' : 'chip--positive';
}

const asking = ref(false);

/** What the server named when it refused, once it has: the organizations and the markets. */
const refused = ref<{ organizations: string[]; markets: OwnedMarket[] } | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);

const deletion = useDialogSubmit({
  opening: () => asking.value,
  failure: 'Your account could not be deleted.',
});

function openDialog() {
  refused.value = null;
  asking.value = true;
}

function closeDialog() {
  asking.value = false;
}

/**
 * The markets the reader can reach, to find the id of each one the refusal names. A read that fails
 * only costs the links: the refusal still says which markets stand in the way.
 */
async function reachableMarkets() {
  try {
    return await fetchMarkets();
  } catch {
    return [];
  }
}

/**
 * Delete the account. A 409 is an answer and not a failure: the write is done as a question
 * answered, and what stands in the way is said in the dialog, which stays. Any other failure is the
 * shell's refusal line, and the person stays signed in.
 */
async function confirm() {
  const email = address.value;
  if (!email) return;
  await deletion.submit(
    async (isCurrent) => {
      try {
        await deleteAccount(email);
        return 'deleted' as const;
      } catch (error) {
        const owned = ownershipRefusal(error);
        if (!owned) throw error;
        const reachable = owned.markets.length ? await reachableMarkets() : [];
        if (isCurrent()) {
          refused.value = {
            organizations: owned.organizations,
            markets: ownedMarkets(owned.markets, reachable),
          };
        }
        return 'refused' as const;
      }
    },
    {
      done: async (outcome) => {
        if (outcome === 'deleted') {
          asking.value = false;
          await signOut(router);
          return;
        }
        // The delete went with the answer, so focus goes to the one control left that closes.
        await nextTick();
        closeButton.value?.focus();
      },
    },
  );
}
</script>

<template>
  <div class="account-view" data-testid="account">
    <div class="header">
      <h1 data-testid="account-heading">Your account</h1>
    </div>

    <div class="sections">
      <section class="card" aria-labelledby="account-signed-in">
        <div class="card-words">
          <h2 id="account-signed-in" class="label">Signed in as</h2>
          <p class="address" data-testid="account-email"><EmailAddress :words="address" /></p>
        </div>
        <div class="card-actions">
          <RouterLink
            :to="CHANGE_PASSWORD"
            class="btn btn--secondary"
            aria-current-value="false"
            data-testid="account-change-password"
          >
            Change password
          </RouterLink>
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="account-sign-out"
            @click="signOut(router)"
          >
            Sign out
          </button>
        </div>
      </section>

      <section
        class="card card--stacked"
        aria-labelledby="account-organizations-heading"
        data-testid="account-organizations"
      >
        <div class="card-words">
          <h2 id="account-organizations-heading" class="heading">Your organizations</h2>
          <p class="words">The role you hold in each.</p>
        </div>
        <p v-if="loading" class="words">Loading your organizations…</p>
        <ReadFailed v-else-if="errorMessage" name="account" :message="errorMessage" @retry="read" />
        <p v-else-if="organizations.length === 0" class="words">You are not in any organization.</p>
        <ul v-else class="organizations">
          <li
            v-for="org in organizations"
            :key="org.id"
            class="organization"
            data-testid="account-organization"
          >
            <span class="organization-name">{{ org.name }}</span>
            <span v-if="org.userRole" class="chip" :class="roleChip(org)">
              {{ getRoleDisplayName(org.userRole) }}
            </span>
          </li>
        </ul>
      </section>

      <section class="card" aria-labelledby="account-delete-heading">
        <div class="card-words">
          <h2 id="account-delete-heading" class="heading">Delete account</h2>
          <p class="words">
            Deleting your account removes your sign-in for good, and it cannot be undone. An account
            that owns an organization or a market cannot be deleted until that is handed on or
            deleted.
          </p>
        </div>
        <div class="card-actions">
          <button
            type="button"
            class="btn btn--secondary btn--destructive"
            :disabled="!address"
            data-testid="account-delete-button"
            @click="openDialog"
          >
            Delete account
          </button>
        </div>
      </section>
    </div>

    <AppDialog
      :open="asking"
      :title="refused ? 'Your account cannot be deleted yet' : `Delete ${address}?`"
      testid="account-delete"
      destructive
      confirm-label="Delete account"
      :size="refused ? 'wide' : 'narrow'"
      scroll="body"
      :submission="deletion"
      @close="closeDialog"
      @submit="confirm"
    >
      <div data-testid="account-delete-dialog">
        <div v-if="refused" class="refused" data-testid="account-delete-refused">
          <p class="dialog-text">
            Nothing was deleted. Hand on or delete these first, then try again.
          </p>
          <div v-if="refused.organizations.length" class="owned">
            <h3 class="owned-heading">Organizations you own</h3>
            <ul class="owned-list">
              <li v-for="name in refused.organizations" :key="name">
                <RouterLink to="/organizations" class="link-alone">{{ name }}</RouterLink>
              </li>
            </ul>
          </div>
          <div v-if="refused.markets.length" class="owned">
            <h3 class="owned-heading">Markets you are the Owner of</h3>
            <ul class="owned-list">
              <li v-for="market in refused.markets" :key="market.id ?? market.name">
                <RouterLink v-if="market.id" :to="marketPath(market.id)" class="link-alone">
                  {{ market.name }}
                </RouterLink>
                <span v-else class="owned-name">{{ market.name }}</span>
              </li>
            </ul>
          </div>
        </div>
        <p v-else class="dialog-text">
          This deletes the account <strong><EmailAddress :words="address" /></strong> for good. It
          cannot be undone, and you will be signed out.
        </p>
      </div>
      <template #actions>
        <button
          v-if="refused"
          ref="closeButton"
          type="button"
          class="btn btn--secondary"
          data-testid="account-delete-close"
          @click="closeDialog"
        >
          Close
        </button>
        <template v-else>
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="account-delete-cancel-button"
            :disabled="deletion.sending.value"
            @click="closeDialog"
          >
            Cancel
          </button>
          <button
            type="submit"
            class="btn btn--destructive"
            data-testid="account-delete-confirm"
            :disabled="deletion.sending.value"
          >
            {{ deletion.sending.value ? 'Deleting…' : 'Delete account' }}
          </button>
        </template>
      </template>
    </AppDialog>
  </div>
</template>

<style scoped>
/* The list column Markets and Organizations stand in, its gutter narrowing on a phone as theirs
   does. */
.account-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--list-max);
  margin: 0 auto;
  padding: var(--space-8);
}

@media (width <= 640px) {
  .account-view {
    padding: var(--space-4);
  }
}

.header {
  padding-bottom: var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.header h1 {
  margin: 0;
  font-size: var(--text-xl);
  font-weight: 600;
  color: var(--mm-black);
}

.sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding-top: var(--space-6);
}

/* A card as the lists' are: words at the start, what to do about them at the end, going under the
   words where the two cannot share a line. */
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6);
  border: 1.5px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: white;
  box-shadow: var(--shadow-card);
}

/* The organizations' card holds a list under its heading, not an action beside it. */
.card--stacked {
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: var(--space-3);
}

@media (width <= 640px) {
  .card {
    padding: var(--space-4);
  }
}

.card-words {
  display: flex;
  flex: 1 1 18rem;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

/* In the stacked card the column is the card's height, so the words take only what they need. */
.card--stacked .card-words {
  flex: none;
}

.card-words > * {
  margin: 0;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

/* A link drawn as a button keeps the button's own words, not a link's underline. */
a.btn {
  text-decoration: none;
}

.label {
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--mm-text-muted);
}

.address {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--mm-black);
}

.heading {
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.words {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.organizations {
  margin: 0;
  padding: 0;
  list-style: none;
}

.organization {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--control-height);
  padding: var(--space-2) 0;
  border-top: 1px solid var(--mm-border-soft);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.organization-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.organization .chip {
  flex: none;
}

.dialog-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.refused {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.owned-heading {
  margin: 0 0 var(--space-1);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.owned-list {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}

.owned-list .link-alone {
  overflow-wrap: anywhere;
}

.owned-name {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}
</style>
