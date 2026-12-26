<script setup lang="ts">
import { computed } from 'vue';
import { IntakeMode, type Market } from '@/assets/types/datatypes';
import { blockerLink } from '@/utils/blockerLink';
import { firstImportBlockers } from '@/utils/importPhase';
import { intakeModeOf } from '@/utils/marketGuide';

const props = defineProps<{
  market: Market;
  fileName: string;
}>();

type Part = { text: string; to?: string };

const IMPORT_NEXT =
  "Import them with Import responses, the next step at the top of the market's pages";

const parts = computed((): Part[] => {
  const line: Part[] = [{ text: `Drafted from ${props.fileName}. No responses were imported.` }];
  if (intakeModeOf(props.market) !== IntakeMode.Csv) return line;

  const blockers = firstImportBlockers(props.market);
  if (!blockers.length) return [...line, { text: ` ${IMPORT_NEXT}.` }];

  line.push({ text: ` ${IMPORT_NEXT}, once the market is ready. Still needed before the import:` });
  const linked = blockers.flatMap((blocker) => {
    const to = blockerLink(props.market, blocker);
    return to && blocker.resolutionLabel ? [{ text: blocker.resolutionLabel, to }] : [];
  });
  linked.forEach((link, index) => {
    line.push({ text: index ? ', ' : ' ' }, link);
  });
  if (linked.length) line.push({ text: '.' });
  for (const blocker of blockers) {
    const to = blockerLink(props.market, blocker);
    if (!(to && blocker.resolutionLabel)) line.push({ text: ` ${blocker.message}` });
  }
  return line;
});
</script>

<template>
  <p class="drafted-from" role="status" data-testid="drafted-from">
    <template v-for="(part, index) in parts" :key="index"
      ><router-link
        v-if="part.to"
        :to="part.to"
        class="drafted-from-link"
        data-testid="drafted-from-link"
        >{{ part.text }}</router-link
      ><template v-else>{{ part.text }}</template></template
    >
  </p>
</template>

<style scoped>
.drafted-from {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  background: var(--mm-chip-informational);
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-black);
}

.drafted-from-link {
  color: var(--mm-blue);
  text-decoration: underline;
  white-space: nowrap;
}
</style>
