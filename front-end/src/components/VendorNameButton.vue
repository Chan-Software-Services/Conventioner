<script setup lang="ts">
import VendorIdentity from '@/components/VendorIdentity.vue';
import type { VendorNames } from '@/utils/vendorIdentity';

defineProps<{
  email: string;
  names: VendorNames;
  business?: string;
  testid: string;
}>();

const emit = defineEmits<{ open: [] }>();
</script>

<template>
  <button type="button" class="vendor-name-button" :data-testid="testid" @click="emit('open')">
    <VendorIdentity :email="email" :names="names" :business="business" />
    <span class="visually-hidden">: their details</span>
  </button>
</template>

<style scoped>
.vendor-name-button {
  --focus-border-offset: var(--focus-border-width);
  display: inline-flex;
  align-items: center;
  min-width: 0;
  min-height: var(--target-min);
  max-width: 100%;
  padding: 0;
  border: none;
  border-radius: var(--radius-control);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.vendor-name-button :deep(.vendor-identity-name) {
  color: var(--mm-text-link);
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
