<script setup lang="ts">
import { computed } from 'vue';
import { highlightCandidates } from '@/utils/reviewHighlights';
import type { EssentialFormOptions, FormField } from '@/assets/types/datatypes';

const props = defineProps<{
  fields: FormField[];
  essentialOptions: EssentialFormOptions;
  highlights: string[];
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: 'update:highlights', value: string[]): void }>();

const offered = computed(() => highlightCandidates(props.fields, props.essentialOptions));

const strays = computed(() => {
  const known = new Set(offered.value.map((candidate) => candidate.key));
  return props.highlights
    .filter((key) => !known.has(key))
    .map((key) => ({
      key,
      label: key.replace(/^essential_/, '').replace(/_/g, ' '),
      custom: true,
    }));
});

const candidates = computed(() => [...offered.value, ...strays.value]);

function marked(key: string): boolean {
  return props.highlights.includes(key);
}

function toggle(key: string, on: boolean) {
  if (props.disabled) return;
  emit(
    'update:highlights',
    on ? [...props.highlights, key] : props.highlights.filter((k) => k !== key),
  );
}
</script>

<template>
  <div class="highlights" data-testid="review-highlights">
    <p class="highlights-help">
      A reviewer reads these first, and everything else folds away behind them.
    </p>
    <slot name="decision" />

    <p v-if="!candidates.length" class="highlights-empty" data-testid="review-highlights-empty">
      This market asks nothing yet, so there is nothing to put first.
    </p>

    <label
      v-for="candidate in candidates"
      :key="candidate.key"
      class="highlight-choice"
      :class="{ marked: marked(candidate.key), disabled }"
      :data-testid="`review-highlight-${candidate.key}`"
    >
      <input
        type="checkbox"
        :checked="marked(candidate.key)"
        :disabled="disabled"
        @change="toggle(candidate.key, ($event.target as HTMLInputElement).checked)"
      />
      <span class="highlight-label">{{ candidate.label }}</span>
      <span v-if="!candidate.custom" class="highlight-kind">essential question</span>
    </label>
  </div>
</template>

<style scoped>
.highlights {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
}

.highlights-help,
.highlights-empty {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  line-height: 1.4;
}

.highlight-choice {
  display: flex;
  align-items: center;
  gap: var(--space-2);

  min-height: var(--target-min);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  cursor: pointer;
}

.highlight-choice.marked {
  border-color: var(--mm-green);
}

.highlight-choice.disabled {
  cursor: not-allowed;
  background: var(--mm-beige);
}

.highlight-label {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.highlight-kind {
  flex-shrink: 0;
  margin-left: auto;
  white-space: nowrap;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.highlight-choice.disabled .highlight-kind {
  color: var(--mm-text-muted-on-beige);
}
</style>
