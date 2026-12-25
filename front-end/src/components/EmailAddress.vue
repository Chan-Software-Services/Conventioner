<script setup lang="ts">
import { computed } from 'vue';
import { addressParts, dotPieces, hyphenRuns, type AddressPart } from '@/utils/addressParts';

const props = defineProps<{
  words: string | readonly AddressPart[];
}>();

const parts = computed(() =>
  typeof props.words === 'string' ? addressParts(props.words) : props.words,
);
</script>

<template>
  <template v-for="(part, p) in parts" :key="p"
    ><template v-if="part.kind === 'text'">{{ part.text }}</template
    ><template v-else
      ><span v-for="(half, h) in [part.local, part.domain]" :key="h" class="email-address"
        ><span
          v-for="(piece, d) in dotPieces(half)"
          :key="d"
          :class="{ 'email-address-break': h || d }"
          ><template v-for="(run, r) in hyphenRuns(piece)" :key="r"
            ><span v-if="run.held" class="email-address-held">{{ run.text }}</span
            ><template v-else>{{ run.text }}</template></template
          ></span
        ></span
      ></template
    ></template
  >
</template>

<style scoped>
.email-address {
  overflow-wrap: anywhere;
}

@media print {
  .data-table :is(th, td) .email-address {
    overflow-wrap: normal;
  }
}

.email-address-break::before {
  content: '\200B';
  content: '\200B' / '';
}

.email-address-held {
  white-space: nowrap;
}
</style>
