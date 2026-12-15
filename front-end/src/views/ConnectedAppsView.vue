<script setup lang="ts">
/**
 * The Connected apps page, `/account/connected-apps` (T847): every AI app, such as Claude or
 * ChatGPT, connected to the signed-in organizer's account, with what it may do and when it was
 * connected and last used. The account menu leads here.
 *
 * Disconnect asks first, then ends the connection at once and reads the list again, so the row
 * goes with the server's word and not the page's. An app already gone (the server's 404) reads as
 * disconnected. With no app, the page gives the connector's address to add; with the connector off,
 * it says so.
 */
import { onMounted, ref } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import { getApiErrorMessage, getApiErrorStatus } from '@/utils/api';
import {
  DISCONNECT_FAILED,
  DISCONNECT_SENTENCE,
  NOT_READ_APPS,
  OFF_SENTENCE,
  connectedWords,
  disconnectApp,
  disconnectTitle,
  fetchConnectedApps,
  fetchConnectorAddress,
  lastUsedWords,
  mayWords,
  noneSentence,
  type ConnectedApp,
} from '@/utils/connectedApps';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const apps = ref<ConnectedApp[]>([]);
const loading = ref(true);
const errorMessage = ref('');
const off = ref(false);
/** The connector's address, read only once there is no app to list. */
const address = ref<string | null>(null);

async function read() {
  loading.value = true;
  errorMessage.value = '';
  off.value = false;
  try {
    apps.value = await fetchConnectedApps();
    address.value = null;
    if (apps.value.length === 0) {
      address.value = await fetchConnectorAddress().catch(() => null);
    }
  } catch (error) {
    apps.value = [];
    // The connector answers 404 on every route when it is not set up, and on no other occasion.
    if (getApiErrorStatus(error) === 404) off.value = true;
    else errorMessage.value = getApiErrorMessage(error, NOT_READ_APPS);
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void read();
});

/** The app Disconnect is asking about, or none while the dialog is closed. */
const asking = ref<ConnectedApp | null>(null);
const submission = useDialogSubmit({ opening: () => asking.value, failure: DISCONNECT_FAILED });

async function confirm() {
  const app = asking.value;
  if (!app) return;
  await submission.submit(
    async () => {
      try {
        await disconnectApp(app.id);
      } catch (error) {
        // Already gone, as when it was disconnected in another tab: the read says what stands.
        if (getApiErrorStatus(error) !== 404) throw error;
      }
    },
    {
      done: () => {
        asking.value = null;
        void read();
      },
      refused: (error) => getApiErrorMessage(error, DISCONNECT_FAILED),
    },
  );
}
</script>

<template>
  <div class="connected-apps-view">
    <div class="header">
      <h1 data-testid="connected-apps-heading">Connected apps</h1>
    </div>

    <div class="content-block">
      <p v-if="loading" class="empty-state" data-testid="connected-apps-loading">
        Loading connected apps…
      </p>
      <ReadFailed
        v-else-if="errorMessage"
        name="connected-apps"
        :message="errorMessage"
        @retry="read"
      />
      <p v-else-if="off" class="empty-state" data-testid="connected-apps-off">
        {{ OFF_SENTENCE }}
      </p>
      <p v-else-if="apps.length === 0" class="empty-state" data-testid="connected-apps-none">
        {{ noneSentence(address) }}
      </p>
      <ul v-else class="connected-apps-list" data-testid="connected-apps-list">
        <li v-for="app in apps" :key="app.id" class="connected-app" data-testid="connected-app-row">
          <div class="connected-app-words">
            <p class="connected-app-name">{{ app.clientName }}</p>
            <p class="connected-app-host">{{ app.clientHost }}</p>
            <p class="connected-app-may">{{ mayWords(app) }}</p>
            <p class="connected-app-when">
              {{ connectedWords(app) }}<span aria-hidden="true"> · </span>
              <span class="connected-app-used">{{ lastUsedWords(app) }}</span>
            </p>
          </div>
          <button
            type="button"
            class="btn btn--secondary"
            data-testid="connected-app-disconnect"
            @click="asking = app"
          >
            Disconnect
          </button>
        </li>
      </ul>
    </div>

    <AppDialog
      :open="asking !== null"
      :title="disconnectTitle(asking?.clientName ?? '')"
      testid="disconnect-app"
      destructive
      confirm-label="Disconnect"
      :submission="submission"
      @close="asking = null"
      @submit="confirm"
    >
      <p class="disconnect-text">{{ DISCONNECT_SENTENCE }}</p>
    </AppDialog>
  </div>
</template>

<style scoped>
/* The list column Markets and Organizations stand in, its gutter narrowing on a phone as theirs
   does. */
.connected-apps-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--list-max);
  margin: 0 auto;
  padding: var(--space-8);
}

@media (width <= 640px) {
  .connected-apps-view {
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
  overflow-wrap: anywhere;
}

.connected-apps-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  margin: 0;
  padding: 0;
  list-style: none;
}

.connected-app {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6);
  border: 1.5px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: white;
  box-shadow: var(--shadow-card);
}

@media (width <= 640px) {
  .connected-app {
    flex-direction: column;
    padding: var(--space-4);
  }
}

.connected-app-words {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.connected-app-words p {
  margin: 0;
}

.connected-app-name {
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.connected-app-host {
  font-family: monospace;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.connected-app-may {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.connected-app-when {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.disconnect-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  text-wrap: balance;
}
</style>
