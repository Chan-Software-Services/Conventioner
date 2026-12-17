<script setup lang="ts">
/**
 * The approval link's page, `/organizations/approval` (T832): where a club uses the link its site
 * admin sent it, to let one of its organizations create markets.
 *
 * The link reads `/organizations/approval#<token>`. The token is a secret that approves, once, so
 * the page moves it out of the address as its first act: into `sessionStorage`, which a refresh and
 * the sign-in's round trip keep and a closed tab does not, and the address is replaced without the
 * fragment, so the history, the sign-in page's `next` and a copied address never carry it. It is
 * sent only in the body of a POST, never in a URL, and dropped once the link is used or has ended.
 *
 * The route is public, since a club arrives signed out. The shell does not probe the session on a
 * public page, so this page decides for itself: no address in `localStorage` is signed out, and so
 * is a 401 from reading the link (a session that ended). Signed out, it sends the visitor to sign
 * in with this page as `next`; an account made there is verified in another tab, and the link is
 * opened again from the message it came in.
 *
 * Signed in, it reads the link, which writes nothing, and offers the reader's own organizations
 * that are not approved yet, and "A new organization". A refusal of the choice (an organization
 * that is already approved, one that is not theirs) is said under it and keeps the token; a link
 * that ended is said, and drops it.
 *
 * A reload after the claim was made but not finished (a write cut between the two) reads the
 * account's own unfinished claim back: its one organization, chosen, and no "A new organization";
 * a claim whose new organization was not made asks its name again.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import ReadFailed from '@/components/ReadFailed.vue';
import { api, getApiErrorMessage, getApiErrorStatus } from '@/utils/api';
import { signedInEmail } from '@/utils/signedIn';
import { loginAddress } from '@/utils/signInNext';
import { useSubmit } from '@/utils/useSubmit';

const PATH = '/organizations/approval';
/** Where the token waits while the page is open, the sign-in's round trip included. */
const TOKEN_KEY = 'conventioner.approvalLinkToken';
/** The choice that is no listed organization, and makes one. */
const NEW_ORGANIZATION = 'new';

const LINK_ENDED_CODE = 'approval_link_ended';
const LINK_ENDED_FALLBACK =
  'This approval link has been used, has run out, or was withdrawn. Ask for a new one.';

interface Choice {
  id: string;
  name: string;
}

const route = useRoute();
const router = useRouter();

function storedToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function keepToken(token: string) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage refused: the token stays in this page's memory, and a refresh asks for the link again.
  }
}

function dropToken() {
  token.value = '';
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing was kept.
  }
}

/**
 * The first act of the page, before anything reads the address or builds a sign-in one: the
 * fragment's token goes into storage and out of the address.
 */
function takeTokenFromAddress(): string {
  const fromAddress = route.hash.replace(/^#/, '');
  if (!fromAddress) return storedToken();
  keepToken(fromAddress);
  void router.replace({ path: route.path, query: route.query });
  return fromAddress;
}

const token = ref(takeTokenFromAddress());

type Stage = 'reading' | 'signed-out' | 'choosing' | 'failed' | 'ended' | 'done';
const stage = ref<Stage>(token.value && !signedInEmail() ? 'signed-out' : 'reading');
const readFailure = ref('');
const endedWords = ref('');
const choices = ref<Choice[]>([]);
const choice = ref('');
/** The link holds this account's unfinished claim: its one organization is the only choice. */
const resuming = ref(false);
const organizationName = ref('');
const approvedName = ref('');

function isEnded(error: unknown): boolean {
  const data = (error as { response?: { data?: { code?: unknown } } })?.response?.data;
  return getApiErrorStatus(error) === 404 && data?.code === LINK_ENDED_CODE;
}

function linkEnded(error: unknown) {
  endedWords.value = getApiErrorMessage(error, LINK_ENDED_FALLBACK);
  dropToken();
  stage.value = 'ended';
}

async function readLink() {
  if (!token.value) return;
  stage.value = 'reading';
  readFailure.value = '';
  try {
    const { data } = await api.post('/approval-links/read', { token: token.value });
    choices.value = (data?.organizations ?? []) as Choice[];
    resuming.value = data?.resuming === true && choices.value.length > 0;
    if (choices.value.length === 0) choice.value = NEW_ORGANIZATION;
    else choice.value = resuming.value ? choices.value[0].id : '';
    stage.value = 'choosing';
  } catch (error) {
    if (getApiErrorStatus(error) === 401) {
      stage.value = 'signed-out';
    } else if (isEnded(error)) {
      linkEnded(error);
    } else {
      readFailure.value = getApiErrorMessage(error, 'Could not read this approval link.');
      stage.value = 'failed';
    }
  }
}

onMounted(() => {
  if (token.value && stage.value === 'reading') void readLink();
});

/**
 * A link opened in a tab already on this page only changes the address's fragment, which does not
 * load the page again: the new token is taken as the first one was, and read.
 */
watch(
  () => route.hash,
  (hash) => {
    if (!hash || route.path !== PATH) return;
    token.value = takeTokenFromAddress();
    if (!signedInEmail()) {
      stage.value = 'signed-out';
      return;
    }
    void readLink();
  },
);

const approval = useSubmit({ failure: 'Could not approve this organization.' });

const choosingNew = computed(() => choice.value === NEW_ORGANIZATION);
const canApprove = computed(
  () => !!choice.value && (!choosingNew.value || !!organizationName.value.trim()),
);

/** A change of choice or of the name takes a refusal back to editing. */
function edited() {
  approval.edit();
}

async function approve() {
  if (!canApprove.value) return;
  const body = choosingNew.value
    ? { token: token.value, organizationName: organizationName.value.trim() }
    : { token: token.value, organizationId: choice.value };
  await approval.submit(
    async () => {
      const { data } = await api.post('/approval-links/redeem', body);
      return data?.organization as Choice;
    },
    {
      done: (organization) => {
        approvedName.value = organization.name;
        dropToken();
        stage.value = 'done';
      },
      refused: (error) => {
        if (isEnded(error)) {
          linkEnded(error);
          return;
        }
        if (getApiErrorStatus(error) === 401) {
          stage.value = 'signed-out';
          return;
        }
        // Anything else is about the choice: its sentence under it, the token kept.
      },
    },
  );
}
</script>

<template>
  <div class="approval-link-view">
    <div class="header">
      <h1 data-testid="approval-link-heading">Approve an organization</h1>
    </div>

    <div class="content-block">
      <p
        v-if="!token && stage !== 'done' && stage !== 'ended'"
        data-testid="approval-link-no-token"
      >
        Open the approval link you were sent.
      </p>

      <template v-else-if="stage === 'signed-out'">
        <p data-testid="approval-link-signed-out">
          Sign in, or create an account, to use this approval link.
        </p>
        <p class="note">After creating an account, open the link again.</p>
        <RouterLink
          :to="loginAddress(PATH)"
          class="btn btn--primary"
          data-testid="approval-link-sign-in"
        >
          Sign in
        </RouterLink>
      </template>

      <p v-else-if="stage === 'reading'" class="note" data-testid="approval-link-reading">
        Reading the approval link…
      </p>

      <ReadFailed
        v-else-if="stage === 'failed'"
        name="approval-link"
        :message="readFailure"
        @retry="readLink"
      />

      <p v-else-if="stage === 'ended'" role="alert" data-testid="approval-link-ended">
        {{ endedWords }}
      </p>

      <template v-else-if="stage === 'done'">
        <p data-testid="approval-link-done">{{ approvedName }} can now create markets.</p>
        <RouterLink to="/markets" class="btn btn--primary" data-testid="approval-link-markets">
          Markets
        </RouterLink>
      </template>

      <form v-else class="choose" data-testid="approval-link-form" @submit.prevent="approve">
        <fieldset class="choices">
          <legend class="field-label">Which organization can create markets?</legend>
          <label v-for="option in choices" :key="option.id" class="choice">
            <input
              v-model="choice"
              type="radio"
              name="approval-link-organization"
              :value="option.id"
              :data-testid="`approval-link-choice-${option.id}`"
              @change="edited"
            />
            <span class="choice-name">{{ option.name }}</span>
          </label>
          <label v-if="!resuming" class="choice">
            <input
              v-model="choice"
              type="radio"
              name="approval-link-organization"
              :value="NEW_ORGANIZATION"
              data-testid="approval-link-choice-new"
              @change="edited"
            />
            <span class="choice-name">A new organization</span>
          </label>
        </fieldset>

        <div v-if="choosingNew" class="name-field">
          <label class="field-label" for="approval-link-name">Organization name</label>
          <input
            id="approval-link-name"
            v-model="organizationName"
            type="text"
            class="field"
            autocomplete="off"
            data-testid="approval-link-name"
            @input="edited"
          />
        </div>

        <p
          v-if="approval.sentence.value"
          class="refusal"
          role="alert"
          data-testid="approval-link-refusal"
        >
          {{ approval.sentence.value }}
        </p>

        <div>
          <button
            type="submit"
            class="btn btn--primary"
            :disabled="!canApprove || approval.sending.value"
            data-testid="approval-link-approve"
          >
            Approve
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
/* A narrow column, as a form page's: one question and one button, on a phone as on a desktop. */
.approval-link-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 36rem;
  margin: 0 auto;
  padding: var(--space-8);
}

@media (width <= 640px) {
  .approval-link-view {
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
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-4);
  padding-top: var(--space-6);
}

.content-block p {
  margin: 0;
}

.note {
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.choose {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
}

.choices {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  border: 0;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 44px;
}

.choice-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.name-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.refusal {
  color: var(--mm-red);
  font-size: var(--text-sm);
}
</style>
