<script setup lang="ts">
import { inject, ref, type Ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const user = inject<Ref<string | null>>('user', ref(null));
</script>

<template>
  <div class="not-found" data-testid="page-not-found">
    <h1>Page not found</h1>
    <p>There is nothing to see at this address. Check the link you were given.</p>
    <button v-if="user" type="button" class="btn btn--primary" @click="router.push('/markets')">
      Markets
    </button>
    <button v-else type="button" class="btn btn--primary" @click="router.push('/login')">
      Sign in
    </button>
  </div>
</template>

<style scoped>
.not-found {
  padding: var(--space-12) var(--space-4);
  color: var(--mm-black);
}

h1 {
  margin: 0 0 var(--space-3);
  font-size: var(--text-xl);
  font-weight: 600;
}

p {
  margin: 0 0 var(--space-6);
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}
</style>
