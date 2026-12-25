<script setup lang="ts">
import VendorNameButton from '@/components/VendorNameButton.vue';
import { type VendorNames } from '@/utils/vendorIdentity';

defineProps<{
  email: string | null;
  vacantLabel: 'Unassigned' | 'Vacant';
  whole?: boolean;
  names: VendorNames;
  readOnly: boolean;
  notApproved?: boolean;
}>();

const emit = defineEmits<{ open: []; view: [] }>();
</script>

<template>
  <div
    v-if="email"
    class="seat"
    :class="readOnly ? 'seat--record' : 'seat--held'"
    data-testid="tables-seat-occupied"
    :data-vendor-email="email"
  >
    <VendorNameButton
      class="seat-occupant"
      :class="{ 'seat-occupant--whole': whole }"
      :email="email"
      :names="names"
      testid="tables-seat-vendor"
      @open="emit('view')"
    />
    <button
      v-if="!readOnly"
      type="button"
      class="seat-change"
      :aria-label="`Change ${email}'s seat`"
      data-testid="tables-seat-change"
      @click="emit('open')"
    >
      <span class="seat-button-hint" data-testid="tables-seat-hint">Change</span>
    </button>
    <span
      v-if="notApproved"
      class="chip chip--destructive seat-flag"
      data-testid="tables-seat-not-approved"
      >Not approved</span
    >
  </div>
  <div v-else-if="readOnly" class="seat seat--record seat--vacant" data-testid="tables-seat-empty">
    <span :class="vacantLabel === 'Unassigned' ? 'seat-unassigned' : 'seat-vacant'">{{
      vacantLabel
    }}</span>
  </div>
  <button
    v-else
    type="button"
    class="seat seat-button seat--vacant"
    data-testid="tables-seat-empty"
    @click="emit('open')"
  >
    <span :class="vacantLabel === 'Unassigned' ? 'seat-unassigned' : 'seat-vacant'">{{
      vacantLabel
    }}</span>
    <span class="seat-button-hint" data-testid="tables-seat-hint">Assign someone</span>
  </button>
</template>

<style scoped>
.seat {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: var(--space-2);
  min-height: 3.5rem;
  align-self: flex-start;
  width: 20rem;
  max-width: 100%;
  min-width: 0;
  text-align: left;
  padding: var(--space-1) var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: transparent;
  font: inherit;
}

.seat-button,
.seat--held {
  border-color: var(--mm-border);
}

.seat-button {
  cursor: pointer;
}

.seat-button:hover,
.seat--held:hover,
.seat--held:focus-within {
  border-color: var(--mm-green);
  background: var(--mm-beige);
}

.seat-button.seat--vacant {
  border-style: dashed;
}

.seat-change {
  --focus-border-offset: var(--focus-border-width);
  justify-self: end;
  padding: 0;
  border: none;
  border-radius: var(--radius-control);
  background: none;
  font: inherit;
  cursor: pointer;
}

.seat-change .seat-button-hint {
  opacity: 1;
}

.seat-change:hover .seat-button-hint {
  text-decoration: underline;
}

.seat-flag {
  grid-column: 1 / -1;
  justify-self: start;
}

.seat-occupant {
  justify-self: start;
  font-size: var(--text-sm);
  color: var(--mm-black);
  word-break: break-word;
}

.seat-occupant--whole :deep(.vendor-identity-name) {
  font-weight: 600;
}

.seat-vacant {
  font-size: var(--text-sm);
  color: var(--mm-text-muted-on-beige);
  font-style: italic;
}

.seat-unassigned {
  font-size: var(--text-sm);
  color: var(--mm-text-muted-on-beige);
  font-style: italic;
}

.seat-button-hint {
  justify-self: end;
  font-size: var(--text-xs);
  white-space: nowrap;
  color: var(--mm-text-link);
  opacity: 0;
}

.seat-button:hover .seat-button-hint,
.seat-button:focus-visible .seat-button-hint,
.seat--held:hover .seat-button-hint,
.seat--held:focus-within .seat-button-hint {
  opacity: 1;
}

@media (width <= 640px) {
  .seat-change {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    min-width: var(--target-min);
    min-height: var(--target-min);
  }
}
</style>
