<script setup lang="ts">
/**
 * `/connect/refused` (T847): where the back end sends the organizer's browser when an app's
 * request was stopped before the consent screen, because its details could not be read
 * (`reason=client`) or it asked to be sent somewhere it did not register (`reason=redirect`).
 * Such a request is never sent back to the app, whose address cannot be trusted, so this page says
 * why. It is public: the organizer may not be signed in, and reading a reason from the address
 * gives nobody anything.
 */
import { useRoute } from 'vue-router';
import AuthCard from '@/components/AuthCard.vue';
import { refusedSentence } from '@/utils/connectedApps';

const route = useRoute();
const sentence = refusedSentence(route.query.reason);
</script>

<template>
  <AuthCard>
    <h1>Connection stopped</h1>
    <p class="connect-refused-text" role="alert" data-testid="connect-refused-reason">
      {{ sentence }}
    </p>
  </AuthCard>
</template>

<style scoped>
.connect-refused-text {
  margin: var(--space-4) 0 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  line-height: 1.5;
}
</style>
