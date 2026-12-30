<script setup lang="ts">
import { useOrganizationLogo } from '@/utils/useOrganizationLogo';

const props = defineProps<{ source: string | Blob; alt: string; tile?: boolean }>();

const { url, unreadable, refuse } = useOrganizationLogo(() => props.source);
</script>

<template>
  <span
    v-if="!unreadable"
    class="organization-logo"
    :class="{ 'organization-logo--tile': tile }"
    data-testid="organization-logo"
  >
    <img v-if="url" :src="url" :alt="alt" class="organization-logo__image" @error="refuse" />
  </span>
</template>

<style scoped>
.organization-logo {
  display: inline-block;
  flex: none;
  box-sizing: content-box;
  width: var(--space-8);
  height: var(--space-8);
}

.organization-logo--tile {
  width: 44px;
  height: 44px;
  padding: var(--space-1);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.organization-logo__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
