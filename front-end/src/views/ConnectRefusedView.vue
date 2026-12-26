<script setup lang="ts">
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
