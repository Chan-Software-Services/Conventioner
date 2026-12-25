<script setup lang="ts">
import { computed } from 'vue';
import type { RejectionQuestion, RejectionRule } from '@/assets/types/datatypes';
import ChoiceConditions from '@/components/application/ChoiceConditions.vue';

const props = defineProps<{
  questions: RejectionQuestion[];
  rules: RejectionRule[];
  lockReason: string | null;
  disabled?: boolean;
  overturnedBy?: string | null;
  noneReadBack?: boolean;
}>();

const emit = defineEmits<{ 'update:rules': [rules: RejectionRule[]] }>();

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const fixed = computed(() => props.disabled || !!props.lockReason);
</script>

<template>
  <div class="rejections" data-testid="automatic-rejections">
    <p class="rejections-help">
      An application that gives one of these answers arrives in review already rejected, with the
      reason.
      <template v-if="overturnedBy">
        {{ capitalized(overturnedBy) }} can overturn it, and the applicant never sees the reason.
      </template>
      <template v-else>The applicant never sees the reason.</template>
    </p>
    <slot name="decision" />
    <p v-if="lockReason" class="rejections-locked" data-testid="rejection-rules-locked">
      {{ lockReason }}
    </p>

    <p v-if="!rules.length && fixed && !noneReadBack" class="rejections-empty">
      No answer rejects automatically.
    </p>

    <ChoiceConditions
      :questions="questions"
      :conditions="rules"
      :fixed="fixed"
      testid="rejection"
      noun="rule"
      before="Reject when"
      after="is"
      unticked="Tick the answers that reject. Until one is ticked, this rule rejects nobody."
      rejects
      @update:conditions="(next) => emit('update:rules', next)"
    />
    <p v-if="!fixed && !questions.length" class="rejections-empty">
      This market asks no question with answers to choose from, so nothing can reject automatically.
    </p>
  </div>
</template>

<style scoped>
.rejections {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
}

.rejections-help,
.rejections-empty {
  margin: 0;
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-muted);
}

.rejections-locked {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-yellow-on-tint);
}
</style>
