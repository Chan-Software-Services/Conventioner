<script setup lang="ts">
/**
 * The Approvals page, `/organizations/approvals` (T832): every organization in Conventioner, for
 * its site admin alone, each approved or revoked in its own row, and the approval links that let a
 * club approve its own organization.
 *
 * An organization may create markets only once it is approved. The site admin approves by hand
 * here, or makes a link and sends it to the club (`ApprovalLinkView`, `approving-an-organization`).
 * Approve asks nothing, since it only lets an organization start; Revoke asks first, and says that
 * its markets go on as they are. A link's address is shown once, when it is made: only its hash is
 * kept, so a page read later cannot show it again.
 *
 * Every write is held while it sends and sent once for two presses, and the list it changed is read
 * again after it. Someone who is not the site admin is refused by the server, and its sentence is
 * said in the failed-read state, with no row in reach.
 */
import { computed, onMounted, ref } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ListFrame from '@/components/ListFrame.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import { api, getApiErrorMessage } from '@/utils/api';
import { nameHolds } from '@/utils/marketList';
import { signedInEmail } from '@/utils/signedIn';
import { getFormattedTimestamp } from '@/utils/utils';
import { useCopyAddress } from '@/utils/useCopyAddress';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { useSubmit } from '@/utils/useSubmit';

interface SiteOrganization {
  id: string;
  name: string;
  ownerEmail: string | null;
  marketCount: number;
  approved: boolean;
  approvedAt: string | null;
  approvedVia: string | null;
  approvedBy: string | null;
}

interface WaitingLink {
  id: string;
  madeAt: string;
  endsAt: string;
}

/** What a made link shows, once: the address is never kept, so it is never read again. */
interface MadeLink {
  url: string;
  endsAt: string;
}

const organizations = ref<SiteOrganization[]>([]);
const loading = ref(true);
const errorMessage = ref('');

const links = ref<WaitingLink[]>([]);
const linksFailed = ref('');

/** The newest read of each list wins: a write's re-read can overtake a slower earlier one. */
let organizationsRead = 0;
let linksRead = 0;

async function readOrganizations() {
  const mine = ++organizationsRead;
  try {
    const { data } = await api.get('/site-admin/organizations');
    if (mine !== organizationsRead) return;
    organizations.value = (data?.organizations ?? []) as SiteOrganization[];
    errorMessage.value = '';
  } catch (error) {
    if (mine !== organizationsRead) return;
    errorMessage.value = getApiErrorMessage(error, 'Could not read the organizations.');
    organizations.value = [];
  }
}

async function readLinks() {
  const mine = ++linksRead;
  try {
    const { data } = await api.get('/site-admin/approval-links');
    if (mine !== linksRead) return;
    links.value = (data?.links ?? []) as WaitingLink[];
    linksFailed.value = '';
  } catch (error) {
    if (mine !== linksRead) return;
    linksFailed.value = getApiErrorMessage(error, 'Could not read the approval links.');
    links.value = [];
  }
}

async function readAll() {
  loading.value = true;
  errorMessage.value = '';
  linksFailed.value = '';
  await Promise.all([readOrganizations(), readLinks()]);
  loading.value = false;
}

onMounted(() => {
  void readAll();
});

/**
 * The rows are a `ListFrame`: "Find an organization" past 12, finding a name or an owner's address,
 * and 50 at a time.
 */
const ORGANIZATION = { one: 'organization', many: 'organizations' };
const findsOrganization = (org: SiteOrganization, words: string) =>
  nameHolds(org.name, words) || nameHolds(org.ownerEmail ?? '', words);
const listState = computed(() =>
  loading.value ? 'loading' : errorMessage.value ? 'failed' : 'ready',
);

/**
 * How an organization came to be approved, as a row says it. A site admin's approval says "by you"
 * to the admin who gave it, and names that admin to any other.
 */
const HOW: Record<string, string> = {
  link: 'by link',
  created_by_site_admin: 'as made',
  existing: 'before approvals',
  operator: 'for test markets',
};

function approvalWords(org: SiteOrganization): string {
  if (!org.approved) return 'Not approved';
  if (org.approvedVia === 'site_admin') return `Approved ${byAdmin(org.approvedBy)}`;
  const how = org.approvedVia ? HOW[org.approvedVia] : undefined;
  return how ? `Approved ${how}` : 'Approved';
}

function byAdmin(by: string | null): string {
  if (!by) return 'by the site admin';
  return by.toLowerCase() === (signedInEmail() ?? '').toLowerCase() ? 'by you' : `by ${by}`;
}

const marketsWords = (count: number) => `${count} ${count === 1 ? 'market' : 'markets'}`;

/**
 * Approve, which asks nothing: one write at a time across the rows, so a second press anywhere
 * sends nothing while one is out. A refusal is said in the row it was about.
 */
const approving = useSubmit({ failure: 'Could not approve this organization.' });
const approvalOf = ref('');

async function approve(org: SiteOrganization) {
  if (approving.sending.value) return;
  approvalOf.value = org.id;
  await approving.submit(() => api.put(`/site-admin/organizations/${org.id}/approval`), {
    done: readOrganizations,
    refused: () => {
      // Gone, or changed under this page: the list as it is now.
      void readOrganizations();
    },
  });
}

/** Revoke asks first: the organization it is asked about, and the one write behind its Revoke. */
const revoking = ref<SiteOrganization | null>(null);
const revocation = useDialogSubmit({
  opening: () => revoking.value?.id ?? null,
  failure: 'Could not revoke this approval.',
});

async function revoke() {
  const org = revoking.value;
  if (!org) return;
  await revocation.submit(() => api.delete(`/site-admin/organizations/${org.id}/approval`), {
    done: async () => {
      revoking.value = null;
      await readOrganizations();
    },
    refused: () => {
      void readOrganizations();
    },
    late: () => {
      void readOrganizations();
    },
  });
}

/** Make an approval link: the write, then a dialog that shows the address this once. */
const making = useSubmit({ failure: 'Could not make an approval link.' });
const made = ref<MadeLink | null>(null);
const { copied, copy } = useCopyAddress();

async function makeLink() {
  await making.submit(
    async () => {
      const { data } = await api.post('/site-admin/approval-links');
      return data?.link as { url: string; endsAt: string };
    },
    {
      done: async (link) => {
        made.value = { url: link.url, endsAt: link.endsAt };
        await readLinks();
      },
    },
  );
}

/** Closing drops the address: it was shown once, and is kept nowhere on this page. */
function closeMade() {
  made.value = null;
}

/** Withdraw asks first, as Revoke does. */
const withdrawing = ref<WaitingLink | null>(null);
const withdrawal = useDialogSubmit({
  opening: () => withdrawing.value?.id ?? null,
  failure: 'Could not withdraw this approval link.',
});

async function withdraw() {
  const link = withdrawing.value;
  if (!link) return;
  await withdrawal.submit(() => api.delete(`/site-admin/approval-links/${link.id}`), {
    done: async () => {
      withdrawing.value = null;
      await readLinks();
    },
    refused: () => {
      // Used or ended meanwhile: the list says so by not holding it any more.
      void readLinks();
    },
    late: () => {
      void readLinks();
    },
  });
}
</script>

<template>
  <div class="approvals-view">
    <div class="header">
      <h1 data-testid="approvals-heading">Approvals</h1>
    </div>

    <div class="content-block">
      <ListFrame
        :items="organizations"
        :finds="findsOrganization"
        :item-key="(org) => org.id"
        :noun="ORGANIZATION"
        find-key="search"
        find-label="Find an organization"
        :state="listState"
        :failed-message="errorMessage"
        testid="approvals-list"
        @retry="readAll"
      >
        <template #empty>
          <p class="empty-state">No organizations yet.</p>
        </template>
        <template #row="{ item: org }">
          <div class="org-row" data-testid="approval-row">
            <div class="org-facts">
              <span class="org-name" :title="org.name" data-testid="approval-name">{{
                org.name
              }}</span>
              <span class="org-owner" data-testid="approval-owner">
                <EmailAddress :words="org.ownerEmail ?? 'No owner'" />
              </span>
              <span class="org-meta">
                <span data-testid="approval-markets">{{ marketsWords(org.marketCount) }}</span>
                <span
                  class="org-approval"
                  :class="{ 'org-approval--not': !org.approved }"
                  data-testid="approval-state"
                  >{{ approvalWords(org) }}</span
                >
              </span>
            </div>
            <div class="org-action">
              <button
                v-if="org.approved"
                type="button"
                class="btn btn--secondary btn--destructive"
                :aria-label="`Revoke ${org.name}`"
                :disabled="approving.sending.value"
                data-testid="approval-revoke"
                @click="revoking = org"
              >
                Revoke
              </button>
              <button
                v-else
                type="button"
                class="btn btn--primary"
                :aria-label="`Approve ${org.name}`"
                :disabled="approving.sending.value"
                data-testid="approval-approve"
                @click="approve(org)"
              >
                Approve
              </button>
            </div>
            <p
              v-if="approvalOf === org.id && approving.sentence.value"
              class="row-error"
              role="alert"
              data-testid="approval-row-error"
            >
              {{ approving.sentence.value }}
            </p>
          </div>
        </template>
      </ListFrame>
    </div>

    <section v-if="!loading && !errorMessage" class="links" aria-labelledby="approval-links-title">
      <div class="links-header">
        <h2 id="approval-links-title">Approval links</h2>
        <button
          type="button"
          class="btn btn--secondary"
          :disabled="making.sending.value"
          data-testid="approval-link-make"
          @click="makeLink"
        >
          Make an approval link
        </button>
      </div>
      <p
        v-if="making.sentence.value"
        class="row-error"
        role="alert"
        data-testid="approval-link-error"
      >
        {{ making.sentence.value }}
      </p>

      <ReadFailed
        v-if="linksFailed"
        name="approval-links"
        :message="linksFailed"
        @retry="readLinks"
      />
      <p v-else-if="!links.length" class="empty-state" data-testid="approval-links-none">
        No approval links are waiting.
      </p>
      <ul v-else class="link-list" data-testid="approval-links">
        <li v-for="link in links" :key="link.id" class="link-row" data-testid="approval-link-row">
          <span data-testid="approval-link-when"
            >Made {{ getFormattedTimestamp(link.madeAt) }}, ends
            {{ getFormattedTimestamp(link.endsAt) }}</span
          >
          <button
            type="button"
            class="btn btn--secondary btn--destructive"
            data-testid="approval-link-withdraw"
            @click="withdrawing = link"
          >
            Withdraw
          </button>
        </li>
      </ul>
    </section>

    <AppDialog
      :open="!!revoking"
      :title="`Revoke ${revoking?.name ?? ''}'s approval?`"
      testid="revoke-approval"
      confirm-label="Revoke"
      destructive
      :submission="revocation"
      @close="revoking = null"
      @submit="revoke"
    >
      <p class="dialog-words">It can no longer create markets. Its markets go on as they are.</p>
    </AppDialog>

    <AppDialog
      :open="!!withdrawing"
      title="Withdraw this approval link?"
      testid="withdraw-link"
      confirm-label="Withdraw"
      destructive
      :submission="withdrawal"
      @close="withdrawing = null"
      @submit="withdraw"
    >
      <p class="dialog-words">Nobody can use it any more.</p>
    </AppDialog>

    <AppDialog
      :open="!!made"
      title="Approval link"
      testid="approval-link-made"
      size="wide"
      @close="closeMade"
    >
      <template v-if="made">
        <label class="field-label" for="approval-link-url">Link</label>
        <div class="made-line">
          <input
            id="approval-link-url"
            type="text"
            class="field"
            readonly
            :value="made.url"
            data-testid="approval-link-url"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="approval-link-copy"
            @click="copy(made.url)"
          >
            {{ copied === made.url ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <p class="dialog-words" data-testid="approval-link-sentence">
          Anyone with this link can approve one of their organizations, once, until
          {{ getFormattedTimestamp(made.endsAt) }}. It is shown only now.
        </p>
      </template>
      <template #actions>
        <button
          type="button"
          class="btn btn--primary"
          data-testid="approval-link-made-done"
          @click="closeMade"
        >
          Done
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<style scoped>
/* The list column Markets and Organizations stand in, its gutter narrowing on a phone as theirs
   does. */
.approvals-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--list-max);
  margin: 0 auto;
  padding: var(--space-8);
}

@media (width <= 640px) {
  .approvals-view {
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

.content-block {
  padding-top: var(--space-6);
}

.empty-state {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.org-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
  padding: var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.org-facts {
  display: flex;
  flex: 1 1 14rem;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.org-name {
  font-weight: 600;
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.org-owner,
.org-meta {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.org-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}

.org-approval {
  color: var(--mm-black);
}

.org-approval--not {
  color: var(--mm-text-muted);
}

.org-action {
  flex: 0 0 auto;
}

.row-error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.links {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-top: var(--space-8);
  padding-top: var(--space-6);
  border-top: 1px solid var(--mm-border);
}

.links-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.links-header h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--mm-black);
}

.link-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.link-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
  font-size: var(--text-sm);
}

.made-line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.made-line .field {
  flex: 1 1 14rem;
  min-width: 0;
}

.dialog-words {
  margin: var(--space-3) 0 0;
}
</style>
