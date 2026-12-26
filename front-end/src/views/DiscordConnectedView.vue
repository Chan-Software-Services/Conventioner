<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import AuthCard from '@/components/AuthCard.vue';
import { api, getApiErrorMessage } from '@/utils/api';
import { announceDiscordConnected, announceDiscordNotConnected } from '@/utils/discordConnected';
import { marketPath } from '@/utils/market';

const route = useRoute();

const one = (value: unknown): string => (typeof value === 'string' ? value : '');
const state = one(route.query.state);
const marketId = state.includes('.') ? state.slice(0, state.indexOf('.')) : '';
const back = computed(() => (marketId ? marketPath(marketId, 'tools') : '/markets'));

const error = ref<string | null>(null);
const done = ref(false);

onMounted(async () => {
  const code = one(route.query.code);
  if (!marketId) {
    error.value = 'This page finishes connecting Discord, and was reached without a connection.';
    return;
  }
  if (route.query.error || !code) {
    error.value = 'Discord was not connected: the approval was cancelled.';
    announceDiscordNotConnected(marketId);
    return;
  }
  try {
    await api.post(`/markets/${encodeURIComponent(marketId)}/discord/connection`, { code, state });
    announceDiscordConnected(marketId);
    done.value = true;
  } catch (err) {
    error.value = getApiErrorMessage(err, 'Discord was not connected.');
    announceDiscordNotConnected(marketId);
  }
});
</script>

<template>
  <AuthCard>
    <h1>Connecting Discord</h1>
    <p
      v-if="done"
      class="discord-connected-text"
      role="status"
      data-testid="discord-connected-done"
    >
      Discord is connected. You can close this tab: the market's Tools tab shows the server.
    </p>
    <p v-else-if="!error" class="discord-connected-text" role="status">
      Finishing the connection with Discord…
    </p>
    <template v-else>
      <p class="discord-connected-text" role="alert" data-testid="discord-connected-error">
        {{ error }}
      </p>
      <p v-if="marketId" class="discord-connected-text">You can close this tab.</p>
    </template>
    <RouterLink
      v-if="done || error"
      :to="back"
      class="discord-connected-link"
      data-testid="discord-connected-back"
    >
      {{ marketId ? "Open the market's Tools" : 'Go to your markets' }}
    </RouterLink>
  </AuthCard>
</template>

<style scoped>
.discord-connected-text {
  margin: var(--space-4) 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.5;
}

.discord-connected-link {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  color: var(--mm-text-link);
  text-decoration: underline;
  font-size: var(--text-sm);
}
</style>
