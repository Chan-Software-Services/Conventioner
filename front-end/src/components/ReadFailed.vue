<script setup lang="ts">
defineProps<{ name: string; message: string }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="read-failed" role="alert" :data-testid="`${name}-read-failed`">
    <p>{{ message }}</p>
    <button
      type="button"
      class="btn btn--secondary btn--compact"
      :data-testid="`${name}-retry`"
      @click="$emit('retry')"
    >
      Try again
    </button>
  </div>
</template>

<style scoped>
.read-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin: 0 0 var(--space-3);
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.read-failed p {
  margin: 0;
}
</style>
