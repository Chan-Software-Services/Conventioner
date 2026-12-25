<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import EmailAddress from '@/components/EmailAddress.vue';
import type { NewerEntry } from '@/utils/noteDraft';
import { signedInEmail } from '@/utils/signedIn';
import { getFormattedTimestamp } from '@/utils/utils';

const SWAP_HOLD_MS = 1000;

const props = defineProps<{
  newer: NewerEntry | null;
  saving: boolean;
  waitsId: string;
  testid: string;
}>();

const emit = defineEmits<{ keep: []; take: [] }>();

const sentence = computed(() => {
  const shown = props.newer;
  if (!shown) return '';
  const again = shown.again ? ' again' : '';
  if (!shown.editedBy) return `This note changed${again} while you were writing.`;
  if (shown.editedBy.toLowerCase() === signedInEmail()?.toLowerCase()) {
    return `You changed this note${again} somewhere else while you were writing.`;
  }
  return `${shown.editedBy} changed this note${again} while you were writing.`;
});

const justSwapped = ref(false);
let release: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.newer?.note,
  (note, before) => {
    clearTimeout(release);
    justSwapped.value = note !== undefined && before !== undefined;
    if (justSwapped.value) release = setTimeout(() => (justSwapped.value = false), SWAP_HOLD_MS);
  },
);
onUnmounted(() => clearTimeout(release));
</script>

<template>
  <span class="visually-hidden" role="status"
    ><span :key="newer?.note">{{ sentence }}</span></span
  >
  <div v-if="newer" class="newer-note" :data-testid="`${testid}-newer`">
    <p class="newer-note-line"><EmailAddress :words="sentence" /></p>
    <p class="newer-note-text">{{ newer.note || 'The note is now empty.' }}</p>
    <p v-if="newer.editedAt" class="newer-note-when">
      {{ getFormattedTimestamp(newer.editedAt) }}
    </p>
    <div class="newer-note-choices">
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        :disabled="saving || justSwapped"
        :data-testid="`${testid}-newer-keep`"
        @click="emit('keep')"
      >
        Keep my words
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        :disabled="saving || justSwapped"
        :data-testid="`${testid}-newer-theirs`"
        @click="emit('take')"
      >
        Use theirs
      </button>
    </div>
    <p :id="waitsId" class="newer-note-line">Saving waits until you choose.</p>
  </div>
</template>

<style scoped>
.newer-note {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  overflow-wrap: anywhere;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-sm);
  color: var(--mm-text-yellow-on-tint);
}

.newer-note-line,
.newer-note-text,
.newer-note-when {
  margin: 0;
}

.newer-note-text {
  white-space: pre-wrap;
  font-weight: 600;
}

.newer-note-when {
  font-size: var(--text-xs);
}

.newer-note-choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
