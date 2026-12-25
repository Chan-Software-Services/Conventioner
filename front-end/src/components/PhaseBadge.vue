<script setup lang="ts">
import { computed } from 'vue';
import { MarketPhase, type IntakeMode } from '@/assets/types/datatypes';
import { effectivePhase } from '@/utils/phase';
import { intakeModeOf, pathPhaseLabel } from '@/utils/marketGuide';

const props = defineProps<{ phase?: string | null; intakeMode?: IntakeMode | string | null }>();

const TONE: Record<string, string> = {
  [MarketPhase.Draft]: 'neutral',
  [MarketPhase.Applications]: 'attention',
  [MarketPhase.Assignment]: 'attention',
  [MarketPhase.Offers]: 'attention',
  [MarketPhase.MarketDays]: 'positive',
  [MarketPhase.Archived]: 'neutral',
};

const current = computed(() => effectivePhase(props.phase));
const label = computed(() =>
  pathPhaseLabel(current.value, intakeModeOf({ intakeMode: props.intakeMode as IntakeMode })),
);
const tone = computed(() => TONE[current.value] ?? 'neutral');
</script>

<template>
  <span
    class="chip phase-badge"
    :class="[`chip--${tone}`, `phase-${current}`]"
    data-testid="phase-badge"
  >
    {{ label }}
  </span>
</template>

<style scoped>
.phase-badge {
  font-weight: 600;
}
</style>
