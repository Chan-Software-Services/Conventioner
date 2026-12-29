<script setup lang="ts">
import { computed } from 'vue';
import type { OrganizationLook } from '@/assets/types/datatypes';
import OrganizationLogo from '@/components/OrganizationLogo.vue';

const props = withDefaults(
  defineProps<{
    look: OrganizationLook | null;
    marketName: string;
    logo: string | Blob | null;
    lower?: boolean;
    nameTag?: 'h1' | 'p';
  }>(),
  { nameTag: 'h1' },
);

const coloured = computed(() => Boolean(props.look?.colour));
const white = computed(() => !coloured.value && Boolean(props.look && props.logo));
const branded = computed(() => coloured.value || white.value);
</script>

<template>
  <header
    class="organization-band"
    :class="{
      'organization-band--coloured': coloured,
      'organization-band--white': white,
      'organization-band--lower': lower,
    }"
  >
    <OrganizationLogo v-if="branded && logo" :source="logo" alt="" tile />
    <component :is="nameTag" class="organization-band__name">{{ marketName }}</component>
    <p v-if="branded" class="organization-band__organization">{{ look?.organizationName }}</p>
    <slot />
  </header>
</template>

<style scoped>
.organization-band {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  color: var(--mm-black);
  text-align: center;
}

.organization-band--coloured,
.organization-band--white {
  padding: var(--space-8) var(--space-4);
}

.organization-band--coloured {
  background: var(--brand-fill);
  border-bottom: 6px solid var(--brand-strip);
  color: var(--brand-ink);
}

.organization-band--white {
  background: var(--mm-white);
  border-bottom: 1px solid var(--mm-border);
}

.organization-band--coloured.organization-band--lower,
.organization-band--white.organization-band--lower {
  padding: var(--space-4);
}

.organization-band__name {
  margin: 0;
  max-width: 100%;
  font-family: var(--font-display);
  font-size: var(--text-xl);
  font-weight: bold;
  overflow-wrap: anywhere;
}

.organization-band--coloured.organization-band--lower .organization-band__name,
.organization-band--white.organization-band--lower .organization-band__name {
  font-size: var(--text-lg);
}

.organization-band__organization {
  margin: 0;
  max-width: 100%;
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

@media (width <= 640px) {
  .organization-band--coloured,
  .organization-band--white {
    padding: var(--space-6) var(--space-4);
  }
}
</style>
