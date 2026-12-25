<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

defineProps<{ testid: string }>();

const root = ref<HTMLElement | null>(null);
const block = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

function publish(px: number): void {
  root.value?.style.setProperty('--pinned-tools-h', `${px}px`);
}

onMounted(() => {
  publish(0);
  if (!block.value || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(() => publish(block.value?.getBoundingClientRect().height ?? 0));
  observer.observe(block.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="root" class="pinned-tools">
    <div ref="block" class="pinned-tools__block" :data-testid="testid">
      <slot name="tools" />
    </div>
    <slot />
  </div>
</template>

<style scoped>
@media (width >= 1024px) {
  .pinned-tools__block {
    position: sticky;
    top: calc(var(--banner-h) + var(--market-frame-h));
    z-index: 10;
    background: var(--mm-white);
  }
}
</style>
