<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import AuthCard from '@/components/AuthCard.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import { getApiErrorMessage, getApiErrorStatus } from '@/utils/api';
import {
  ACTS_AS_YOU,
  ACTS_AS_YOU_IN_NONE,
  allowConnection,
  CHANGE_LINE,
  connectHeading,
  denyConnection,
  ENDED_SENTENCE,
  fetchConnectionRequest,
  leaveFor,
  NEVER_READS,
  NOT_ANSWERED,
  NOT_READ,
  READ_LINE,
  type ConnectionRequest,
} from '@/utils/connectedApps';
import { Refusal, useSubmit } from '@/utils/useSubmit';

const route = useRoute();
const requestId = computed(() => String(route.params.requestId ?? ''));

const loading = ref(true);
const connection = ref<ConnectionRequest | null>(null);
const ended = ref('');
const readError = ref('');
const changes = ref(false);
const leaving = ref(false);

const answer = useSubmit({ failure: NOT_ANSWERED });

async function read() {
  loading.value = true;
  readError.value = '';
  try {
    const request = await fetchConnectionRequest(requestId.value);
    connection.value = request;
    changes.value = request.asksToChange;
  } catch (error) {
    if (getApiErrorStatus(error) === 404) {
      ended.value = getApiErrorMessage(error, ENDED_SENTENCE);
    } else {
      readError.value = getApiErrorMessage(error, NOT_READ);
    }
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void read();
});

function send(write: () => Promise<string>) {
  void answer.submit(
    async () => {
      const address = await write();
      if (!/^https?:\/\//i.test(address)) throw new Refusal(NOT_ANSWERED);
      return address;
    },
    {
      done: (address) => {
        leaving.value = leaveFor(address);
      },
      refused: (error) => {
        if (getApiErrorStatus(error) !== 404) return;
        connection.value = null;
        ended.value = getApiErrorMessage(error, ENDED_SENTENCE);
      },
    },
  );
}

const allow = () => send(() => allowConnection(requestId.value, changes.value));
const cancel = () => send(() => denyConnection(requestId.value));

const busy = computed(() => answer.sending.value || leaving.value);
</script>

<template>
  <AuthCard>
    <p v-if="loading" class="connect-text" role="status" data-testid="connect-loading">
      Reading the connection request…
    </p>

    <template v-else-if="ended">
      <h1>Connect an app to Conventioner</h1>
      <p class="connect-text" role="alert" data-testid="connect-ended">{{ ended }}</p>
      <RouterLink to="/markets" class="link-alone" data-testid="connect-markets">
        Go to your markets
      </RouterLink>
    </template>

    <ReadFailed v-else-if="readError" name="connect" :message="readError" @retry="read" />

    <template v-else-if="connection">
      <h1 data-testid="connect-heading">{{ connectHeading(connection.clientName) }}</h1>
      <p class="connect-text" data-testid="connect-comes-from">
        {{ connection.clientName }} comes from
        <span class="connect-host" data-testid="connect-client-host">{{
          connection.clientHost
        }}</span>
        and will return you to
        <span class="connect-host" data-testid="connect-redirect-host">{{
          connection.redirectHost
        }}</span>.
      </p>

      <ul class="connect-powers">
        <li data-testid="connect-read">{{ READ_LINE }}</li>
        <li v-if="connection.asksToChange">
          <label class="connect-change">
            <span class="connect-tick">
              <input
                v-model="changes"
                type="checkbox"
                name="connect-changes"
                data-testid="connect-changes"
                @change="answer.edit()"
              />
            </span>
            {{ CHANGE_LINE }}
          </label>
        </li>
      </ul>

      <p class="connect-text connect-acts" data-testid="connect-acts-as-you">
        {{ connection.organizations.length ? ACTS_AS_YOU : ACTS_AS_YOU_IN_NONE }}
      </p>
      <ul
        v-if="connection.organizations.length"
        class="connect-organizations"
        data-testid="connect-organizations"
      >
        <li v-for="name in connection.organizations" :key="name">{{ name }}</li>
      </ul>
      <p class="connect-text" data-testid="connect-never-reads">{{ NEVER_READS }}</p>

      <p
        v-if="answer.sentence.value"
        class="connect-refused"
        role="alert"
        data-testid="connect-refused"
      >
        {{ answer.sentence.value }}
      </p>

      <div class="connect-actions">
        <button
          type="button"
          class="btn btn--primary"
          :disabled="busy"
          data-testid="connect-allow"
          @click="allow"
        >
          Allow
        </button>
        <button
          type="button"
          class="btn btn--secondary"
          :disabled="busy"
          data-testid="connect-cancel"
          @click="cancel"
        >
          Cancel
        </button>
      </div>
    </template>
  </AuthCard>
</template>

<style scoped>
.connect-text {
  margin: var(--space-4) 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.5;
}

.connect-host {
  font-family: var(--font-code);
  overflow-wrap: anywhere;
}

.connect-powers,
.connect-organizations {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: var(--space-4) 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.5;
}

.connect-organizations {
  margin-top: 0;
  padding-left: var(--space-4);
  list-style: disc;
}

.connect-acts {
  margin-bottom: var(--space-2);
}

.connect-change {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  min-height: var(--target-min);
  line-height: var(--leading);
}

.connect-tick {
  display: flex;
  align-items: center;
  height: 1lh;
}

.connect-refused {
  margin: var(--space-4) 0 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.connect-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-6);
}
</style>
