<script setup lang="ts">
import { ref, useId } from 'vue';

const props = defineProps<{
  accept: string;
  label: string;
  hint?: string;
  busy?: boolean;
  testid: string;
  inputTestid: string;
}>();

const emit = defineEmits<{
  file: [file: File];
}>();

const id = useId();
const labelId = `${id}-label`;
const hintId = `${id}-hint`;

const dragging = ref(false);

function onEnter() {
  if (!props.busy) dragging.value = true;
}

function onChosen(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) emit('file', file);
}

function onDropped(event: DragEvent) {
  dragging.value = false;
  if (props.busy) return;
  const file = event.dataTransfer?.files?.[0];
  if (file) emit('file', file);
}
</script>

<template>
  <label
    class="file-drop-zone"
    :data-testid="testid"
    :data-dragging="dragging"
    :aria-busy="busy ? 'true' : undefined"
    @dragenter.prevent="onEnter"
    @dragover.prevent="onEnter"
    @dragleave="dragging = false"
    @drop.prevent="onDropped"
  >
    <input
      type="file"
      :accept="accept"
      :disabled="busy"
      :aria-labelledby="labelId"
      :aria-describedby="hint ? hintId : undefined"
      :data-testid="inputTestid"
      @change="onChosen"
    />
    <span :id="labelId" class="file-drop-zone-main">{{ label }}</span>
    <span v-if="hint" :id="hintId" class="file-drop-zone-hint">{{ hint }}</span>
  </label>
</template>

<style scoped>
.file-drop-zone {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  align-self: stretch;
  gap: var(--space-2);
  text-align: center;
  padding: var(--space-8) var(--space-6);
  margin-top: var(--space-2);
  border: 2px dashed var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
  cursor: pointer;
  transition:
    border-color 0.12s ease,
    background 0.12s ease;
}

.file-drop-zone:hover,
.file-drop-zone[data-dragging='true'] {
  border-color: var(--mm-green);
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
}

.file-drop-zone:has(input:focus-visible) {
  box-shadow: var(--focus-halo);
}

.file-drop-zone[aria-busy='true'] {
  cursor: progress;
}

.file-drop-zone[aria-busy='true']:hover {
  border-color: var(--mm-border);
  background: var(--mm-beige);
}

.file-drop-zone[aria-busy='true'] .file-drop-zone-main {
  color: var(--mm-text-muted-on-beige);
}

.file-drop-zone input[type='file'] {
  position: absolute;
  inset: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.file-drop-zone > * {
  pointer-events: none;
}

.file-drop-zone-main {
  font-family: var(--font-display);
  font-size: var(--text-md);
  color: var(--mm-black);
}

.file-drop-zone-hint {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  max-width: 42ch;
  line-height: 1.5;
}
</style>
