<script setup lang="ts">
import { computed } from 'vue';
import {
  overrideText,
  placementReasonText,
  reasonIsActionable,
  type PlacementOverride,
  type PlacementReason,
} from '@/utils/placementReason';

const props = defineProps<{
  label: string;
  placement?: string | null;
  price?: string | null;
  reason?: PlacementReason;
  overrides?: PlacementOverride[];
  placeHref?: string | null;
  orphaned?: boolean;
}>();

defineEmits<{ place: [] }>();

const placed = computed(() => !!props.placement);
const overridden = computed(() => (props.overrides?.length ?? 0) > 0);
const state = computed(() => {
  if (!placed.value) return 'unplaced';
  return overridden.value || props.orphaned ? 'overridden' : 'placed';
});
const actionLabel = computed(() => (placed.value ? 'Change assignment' : 'Assign them'));
const canPlace = computed(() => placed.value || reasonIsActionable(props.reason));
</script>

<template>
  <li
    class="vendor-date-card"
    :class="`vendor-date-card--${state}`"
    :data-state="state"
    data-testid="vendors-detail-assignment-item"
  >
    <div class="vendor-date-card-date">{{ label }}</div>

    <div v-if="placed" class="vendor-date-card-detail">
      {{ placement }}
      <span v-if="price" class="vendor-date-card-price" data-testid="vendor-date-card-price">
        {{ price }}
      </span>
      <a
        v-if="canPlace && placeHref"
        class="vendor-date-card-action"
        :href="placeHref"
        data-testid="vendor-date-card-place-link"
        @click.prevent="$emit('place')"
      >
        {{ actionLabel }}
      </a>
      <span v-if="overridden" class="vendor-date-card-flag" data-testid="vendor-date-card-override">
        {{ overrideText(overrides) }}
      </span>
      <span v-if="orphaned" class="vendor-date-card-flag" data-testid="vendor-date-card-orphaned">
        This table is no longer in the plan. Move them or free the seat before publishing.
      </span>
    </div>

    <div v-else class="vendor-date-card-detail" data-testid="vendor-date-card-reason">
      {{ placementReasonText(reason) }}
      <a
        v-if="canPlace && placeHref"
        class="vendor-date-card-action"
        :href="placeHref"
        data-testid="vendor-date-card-place-link"
        @click.prevent="$emit('place')"
      >
        {{ actionLabel }}
      </a>
    </div>
  </li>
</template>

<style scoped>
.vendor-date-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  padding: var(--space-3) var(--space-4);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.vendor-date-card--overridden {
  background: var(--mm-tint-attention-light);
}

.vendor-date-card--overridden .vendor-date-card-date {
  color: var(--mm-text-green);
}

.vendor-date-card--overridden .vendor-date-card-flag {
  color: var(--mm-text-yellow-on-tint);
}

.vendor-date-card-date {
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-green);
}

.vendor-date-card--unplaced .vendor-date-card-date {
  color: var(--mm-text-muted);
}

.vendor-date-card-detail {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.vendor-date-card--unplaced .vendor-date-card-detail {
  color: var(--mm-text-muted);
  font-style: italic;
}

.vendor-date-card-price {
  display: block;
  margin-top: var(--space-hairline);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.vendor-date-card-flag {
  display: block;
  margin-top: var(--space-hairline);
  font-size: var(--text-xs);
  font-style: italic;
  color: var(--mm-text-yellow);
}

.vendor-date-card-action {
  display: flex;
  align-items: center;
  width: fit-content;
  min-height: var(--target-min);
  color: var(--mm-text-link);
  font-style: normal;
  text-decoration: underline;
  cursor: pointer;
}
</style>
