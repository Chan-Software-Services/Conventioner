<script setup lang="ts">
import { computed } from 'vue';
import type { OrganizationLook } from '@/assets/types/datatypes';
import OrganizationLogo from '@/components/OrganizationLogo.vue';
import { bandKind } from '@/utils/organizationLook';

const props = withDefaults(
  defineProps<{
    look: OrganizationLook | null;
    marketName: string;
    logo: string | Blob | null;
    lower?: boolean;
    nameTag?: 'h1' | 'p';
    nameTestid?: string;
  }>(),
  { nameTag: 'h1' },
);

const kind = computed(() => bandKind(props.look, props.logo));
const branded = computed(() => kind.value !== 'plain');
</script>

<template>
  <header
    class="organization-band"
    :class="{ [`organization-band--${kind}`]: branded, 'organization-band--lower': lower }"
    data-testid="organization-band"
  >
    <OrganizationLogo v-if="branded && logo" :source="logo" alt="" tile />
    <component :is="nameTag" class="organization-band__name" :data-testid="nameTestid">{{
      marketName
    }}</component>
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
  overflow-wrap: anywhere;
}

.organization-band--coloured .organization-band__name,
.organization-band--white .organization-band__name {
  font-weight: bold;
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
