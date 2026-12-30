<script setup lang="ts">
import { computed } from 'vue';
import type { OrganizationLook } from '@/assets/types/datatypes';
import OrganizationBand from '@/components/OrganizationBand.vue';
import { bandKind } from '@/utils/organizationLook';
import { useFillsTheWindow } from '@/utils/useFillsTheWindow';

const props = defineProps<{
  look: OrganizationLook | null;
  marketName: string | null;
  logo: string | Blob | null;
  nameTestid: string;
  nameTag?: 'h1' | 'p';
  lower?: boolean;
}>();

const kind = computed(() =>
  props.marketName === null ? 'plain' : bandKind(props.look, props.logo),
);
const factsUnderTheBand = computed(() => props.lower && kind.value !== 'plain');

useFillsTheWindow(() => kind.value !== 'plain');
</script>

<template>
  <div class="banded-page" :class="`banded-page--${kind}`">
    <OrganizationBand
      v-if="marketName !== null"
      :look="look"
      :market-name="marketName"
      :logo="logo"
      :lower="lower"
      :name-tag="nameTag"
      :name-testid="nameTestid"
    >
      <slot v-if="!factsUnderTheBand" name="facts" />
    </OrganizationBand>
    <div class="banded-page__column" data-testid="banded-page-column">
      <div v-if="factsUnderTheBand" class="banded-page__facts"><slot name="facts" /></div>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.banded-page {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.banded-page--plain {
  display: grid;
  grid-template-columns: minmax(0, calc(var(--applicant-max) - 2 * var(--space-4)));
  justify-content: center;
  align-content: start;
  gap: var(--space-6);
  padding: var(--space-8) var(--space-4);
}

.banded-page--plain .banded-page__column {
  display: contents;
}

.banded-page--coloured {
  background: var(--look-ground);
}

.banded-page--coloured .banded-page__column,
.banded-page--white .banded-page__column {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  width: 100%;
  max-width: var(--applicant-max);
  margin: var(--space-6) auto var(--space-8);
  padding: 0 var(--space-4);
}

.banded-page--coloured .banded-page__column {
  width: calc(100% - 2 * var(--space-3));
  padding: var(--space-6);
  border: 1px solid var(--look-ground-line);
  border-radius: var(--radius-card);
  background: var(--mm-white);
}

.banded-page__facts {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  color: var(--mm-black);
  text-align: center;
}

.banded-page__facts:empty {
  display: none;
}

@media (width <= 640px) {
  .banded-page--coloured .banded-page__column {
    margin-top: var(--space-3);
    margin-bottom: var(--space-3);
    padding: var(--space-4);
  }
}
</style>
