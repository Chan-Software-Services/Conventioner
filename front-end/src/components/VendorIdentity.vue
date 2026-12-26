<script setup lang="ts">
import { computed } from 'vue';
import EmailAddress from '@/components/EmailAddress.vue';
import { vendorHeadline, vendorName, type VendorNames } from '@/utils/vendorIdentity';

const props = defineProps<{
  email: string | null | undefined;
  names: VendorNames;
  business?: string;
}>();

const headline = computed(() => vendorHeadline(props.email, props.names));
const named = computed(() => vendorName(props.email, props.names) !== '');
const trades = computed(() => (props.business ?? '').trim());
</script>

<template>
  <span class="vendor-identity" data-testid="vendor-identity">
    <span class="vendor-identity-name" data-testid="vendor-identity-name"
      ><EmailAddress :words="headline"
    /></span>
    <span
      v-if="trades"
      class="vendor-identity-business"
      data-testid="vendor-identity-business"
      :title="trades"
      >{{ trades }}</span
    >
    <span v-if="named" class="vendor-identity-email" data-testid="vendor-identity-email"
      ><EmailAddress :words="email ?? ''"
    /></span>
  </span>
</template>

<style scoped>
.vendor-identity {
  display: inline-flex;
  flex-direction: column;
  min-width: 0;
  max-width: 100%;
}

.vendor-identity-name {
  overflow-wrap: anywhere;
}

.vendor-identity-business {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  overflow: hidden;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  word-break: break-all;
}

.vendor-identity-email {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}
</style>
