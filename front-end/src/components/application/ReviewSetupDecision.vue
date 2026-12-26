<script setup lang="ts">
defineProps<{
  testid: string;
  undecided: boolean;
  waitsOn: string;
  noneOffered: boolean;
  noneLabel: string;
  noneChosen: boolean;
  readBack: string;
}>();

const emit = defineEmits<{ (event: 'choose-none'): void }>();
</script>

<template>
  <div v-if="undecided || noneChosen" class="decision">
    <p v-if="undecided" class="decision-undecided" :data-testid="`${testid}-undecided`">
      Not decided yet. {{ waitsOn }}
    </p>
    <button
      v-if="undecided && noneOffered"
      type="button"
      class="btn btn--secondary"
      :data-testid="`${testid}-none`"
      @click="emit('choose-none')"
    >
      {{ noneLabel }}
    </button>
    <p v-if="noneChosen" class="decision-chosen" :data-testid="`${testid}-none-chosen`">
      {{ readBack }}
    </p>
  </div>
</template>

<style scoped>
.decision {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
}

.decision-undecided {
  align-self: stretch;
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-yellow-on-tint);
}

.decision-chosen {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--mm-black);
}
</style>
