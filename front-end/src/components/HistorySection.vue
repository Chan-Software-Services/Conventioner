<script setup lang="ts">
import { ref } from 'vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import IconExpandUp from '@/components/icons/IconExpandUp.vue';

defineProps<{
  testid: string;
}>();

const open = ref(false);
const read = ref(false);

function toggle() {
  open.value = !open.value;
  if (open.value) read.value = true;
}
</script>

<template>
  <section class="section" :data-testid="testid">
    <h3 :class="{ 'section-heading--closed': !open }">
      <button
        type="button"
        class="section-toggle"
        :aria-expanded="open"
        :aria-controls="`${testid}-body`"
        :data-testid="`${testid}-toggle`"
        @click="toggle"
      >
        History
        <IconExpandUp v-if="open" class="section-toggle-icon" aria-hidden="true" />
        <IconExpandDown v-else class="section-toggle-icon" aria-hidden="true" />
      </button>
    </h3>
    <div v-show="open" :id="`${testid}-body`">
      <slot v-if="read" />
    </div>
  </section>
</template>

<style scoped>
.section h3 {
  margin: 0 0 var(--space-3);
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.section h3.section-heading--closed {
  margin-bottom: 0;
}

.section-toggle {
  --focus-border-offset: var(--focus-border-width);
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--target-min);
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.section-toggle-icon {
  width: var(--space-4);
  height: var(--space-4);
}
</style>
