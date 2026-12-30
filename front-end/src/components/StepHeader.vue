<script setup lang="ts" generic="Id extends string">
import { computed } from 'vue';

const props = defineProps<{
  steps: readonly { id: Id; label: string }[];
  current: Id;
  label: string;
  testid: string;
  stepTestid: string;
}>();

defineEmits<{ select: [id: Id] }>();

const currentIndex = computed(() => props.steps.findIndex((step) => step.id === props.current));
</script>

<template>
  <nav class="step-header" :aria-label="label" :data-testid="testid">
    <ol class="step-list">
      <li v-for="(step, index) in steps" :key="step.id" class="step-item">
        <button
          type="button"
          class="step-button"
          :class="{ 'step-button--current': index === currentIndex }"
          :aria-current="index === currentIndex ? 'step' : undefined"
          :data-testid="`${stepTestid}-${step.id}`"
          @click="$emit('select', step.id)"
        >
          <span class="step-number" data-testid="step-header-number">{{ index + 1 }}</span>
          <span class="step-label">{{ step.label }}</span>
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.step-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.step-item + .step-item::before {
  content: '';
  display: inline-block;
  width: var(--space-6);
  height: 1px;
  margin-right: var(--space-2);
  vertical-align: middle;
  background: var(--mm-border);
}

.step-button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2);
  border: none;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-black);
  font-size: var(--text-sm);
  cursor: pointer;
}

.step-item:first-child .step-button {
  --focus-border-offset: var(--focus-border-width);
  padding-left: 0;
}

.step-button:hover .step-label {
  text-decoration: underline;
}

.step-number {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--space-6);
  height: var(--space-6);
  border: 1px solid var(--mm-border);
  border-radius: 50%;
  background: var(--mm-white);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.step-button--current .step-label {
  font-weight: 600;
}

.step-button--current .step-number {
  border-color: var(--brand-line);
  background: var(--brand-fill);
  color: var(--brand-ink);
}
</style>
