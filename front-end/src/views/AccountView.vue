<script setup lang="ts">
/**
 * Your account, `/account` (T874 trial): who the organizer is signed in as, the organizations they
 * belong to with their role in each, and the three things they do to the account itself - sign out,
 * change the password and delete it. The account menu and the phone's sheet lead here.
 *
 * The address is the one the shell's session probe (`GET /check-session`) answered, handed down as
 * `user` as the app bar reads it. The organizations are `fetchOrganizations`, whose `userRole` is
 * this person's role in each, read again with Try again after a failure. Deleting asks first in
 * `DeleteAccountDialog`, which is also where a refusal for what the person still owns is said.
 */
import { inject, onMounted, ref, type Ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import DeleteAccountDialog from '@/components/DeleteAccountDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import type { Organization } from '@/assets/types/datatypes';
import { getApiErrorMessage } from '@/utils/api';
import { fetchOrganizations } from '@/utils/organizations';
import { getRoleDisplayName } from '@/utils/permissions';
import { signOut } from '@/utils/sessionEnded';

const router = useRouter();
const user = inject<Ref<string | null>>('user', ref(null));

const organizations = ref<Organization[]>([]);
const loading = ref(true);
const errorMessage = ref('');

/** Only the newest read counts: Try again while an earlier one is out. */
let latestRead = 0;
async function read() {
  const thisRead = ++latestRead;
  loading.value = true;
  errorMessage.value = '';
  try {
    const found = await fetchOrganizations();
    if (thisRead === latestRead) organizations.value = found;
  } catch (error) {
    if (thisRead !== latestRead) return;
    organizations.value = [];
    errorMessage.value = getApiErrorMessage(error, 'Your organizations could not be loaded.');
  } finally {
    if (thisRead === latestRead) loading.value = false;
  }
}

onMounted(() => {
  void read();
});

const deleteOpen = ref(false);

/** The role a person holds in an organization, in the words Organizations uses; `chip` colours it. */
const roleChip = (org: Organization) =>
  org.userRole === 'owner' ? 'chip--informational' : 'chip--positive';
</script>

<template>
  <div class="account-view" data-testid="account">
    <div class="header">
      <h1>Your account</h1>
    </div>

    <section class="block" aria-labelledby="account-identity-heading">
      <h2 id="account-identity-heading" class="block-heading">Signed in as</h2>
      <p class="address" data-testid="account-email">
        <EmailAddress v-if="user" :words="user" />
      </p>
      <div class="actions">
        <button
          type="button"
          class="btn btn--secondary"
          data-testid="account-sign-out"
          @click="signOut(router)"
        >
          Sign out
        </button>
        <RouterLink
          to="/reset-password-request"
          class="btn btn--secondary"
          aria-current-value="false"
          data-testid="account-change-password"
        >
          Change password
        </RouterLink>
      </div>
    </section>

    <section class="block" aria-labelledby="account-organizations-heading">
      <h2 id="account-organizations-heading" class="block-heading">Organizations</h2>
      <p v-if="loading" class="quiet">Loading…</p>
      <ReadFailed
        v-else-if="errorMessage"
        name="account-organizations"
        :message="errorMessage"
        @retry="read"
      />
      <p v-else-if="!organizations.length" class="quiet" data-testid="account-organizations-empty">
        You do not belong to an organization yet.
      </p>
      <ul v-else class="organizations" data-testid="account-organizations">
        <li
          v-for="org in organizations"
          :key="org.id"
          class="organization"
          data-testid="account-organization"
        >
          <span class="organization-name">{{ org.name }}</span>
          <span
            v-if="org.userRole"
            class="chip"
            :class="roleChip(org)"
            data-testid="account-organization-role"
          >
            {{ getRoleDisplayName(org.userRole) }}
          </span>
        </li>
      </ul>
    </section>

    <section class="block block--danger" aria-labelledby="account-delete-heading">
      <h2 id="account-delete-heading" class="block-heading">Delete your account</h2>
      <p class="quiet">
        Deleting removes your account for good. An organization or a market you own has to be
        transferred or deleted first.
      </p>
      <div class="actions">
        <button
          type="button"
          class="btn btn--secondary btn--destructive"
          data-testid="account-delete-button"
          @click="deleteOpen = true"
        >
          Delete account
        </button>
      </div>
    </section>

    <DeleteAccountDialog :open="deleteOpen" :email="user ?? ''" @close="deleteOpen = false" />
  </div>
</template>

<style scoped>
/* The list column Markets and Organizations stand in, its gutter narrowing on a phone as theirs
   does. */
.account-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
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

/* A card, as a row of Connected apps is. */
.block {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-6);
  border: 1.5px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: white;
  box-shadow: var(--shadow-card);
}

@media (width <= 640px) {
  .block {
    padding: var(--space-4);
  }
}

.block-heading {
  margin: 0;
  color: var(--mm-black);
  font-size: var(--text-md);
  font-weight: 600;
}

/* What the account is called: the page's one large line, and it wraps rather than cuts. */
.address {
  margin: 0;
  max-width: 100%;
  color: var(--mm-black);
  font-size: var(--text-lg);
  overflow-wrap: anywhere;
}

.quiet {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.organizations {
  align-self: stretch;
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
}

.organization:first-child {
  border-top: none;
}

.organization-name {
  min-width: 0;
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.organization .chip {
  flex: none;
}

/* The one destructive thing on the page keeps to itself, under the others. */
.block--danger {
  border-color: var(--mm-border-soft);
  box-shadow: none;
}
</style>
