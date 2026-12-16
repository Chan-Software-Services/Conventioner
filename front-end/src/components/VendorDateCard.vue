<script setup lang="ts">
/**
 * One market date, for one vendor: what happened to them that day.
 *
 * Three states, one component. The cards existed and had the hole in them: a placed date and an
 * unplaced one carried the same green left border and the unplaced one's content was a bare em
 * dash, so a date with no table read as placed at a glance.
 *
 * The second state - placed against the vendor's own stated preference - is `E11/F02/S02`'s pin
 * override. Tier sets the price, so a vendor charged for a table they did not choose has to be
 * visible as such, and it belongs here rather than in a second override-marking UI elsewhere.
 */
import { computed } from 'vue';
import {
  overrideText,
  placementReasonText,
  reasonIsActionable,
  type PlacementOverride,
  type PlacementReason,
} from '@/utils/placementReason';

const props = defineProps<{
  /** The market date, as it reads to a person. */
  label: string;
  /** Where they were placed, when they were. */
  placement?: string | null;
  /** What that table costs them for the day ("Gold, full table, $35.00"), where the market prices it.
   * The drawer is the organizers' own, so a vendor never reads it (E43/F01/S01, Q20.2). */
  price?: string | null;
  /** Why they were not, when they were not. */
  reason?: PlacementReason;
  /**
   * What this placement overrides about the vendor's own answer, when it overrides anything.
   *
   * A pin that breaks a filter stands - admins edit without restriction - but never silently:
   * tier sets the price, so someone will be charged for a table they did not choose
   * (`E11/F02/S02`).
   */
  overrides?: PlacementOverride[];
  /** Where the organizer can go to act on a `free` reason. */
  placeHref?: string | null;
  /** The placement names a table the plan no longer has (bug 31). */
  orphaned?: boolean;
}>();

defineEmits<{ place: [] }>();

const placed = computed(() => !!props.placement);
const overridden = computed(() => (props.overrides?.length ?? 0) > 0);
const state = computed(() => {
  if (!placed.value) return 'unplaced';
  return overridden.value || props.orphaned ? 'overridden' : 'placed';
});
/**
 * The way from this card to the screen that can change it (`E11/F03/S02`).
 *
 * Offered on a placed date too, not only on a free seat. The trigger for every change is a
 * person - a vendor drops out, a vendor must move - and this panel is where an organizer is
 * looking at that person; the Tables view is the only screen that can answer "where can they go".
 * An unplaced date offers it only when a seat is actually free, because the other three reasons
 * are answered in the plan or in the vendor's own answers, never at a table.
 */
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

    <!-- Never punctuation. An unplaced date used to be an em dash on a card the same colour as a
         placed one. -->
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
/* On the detail panel's white body, matching the cards this replaces. The left border is the
   state, read before any of the text is: a placed date and an unplaced one used to carry the same
   green border, and the unplaced one's content was an em dash. */
.vendor-date-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border: 1px solid var(--mm-border);
  border-left: 4px solid var(--mm-border);
  border-radius: var(--radius-card);
  padding: var(--space-3) var(--space-4);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.vendor-date-card--placed {
  border-left-color: var(--mm-green);
}

.vendor-date-card--overridden {
  border-left-color: var(--mm-yellow);
}

/* Not green, and not red either: an unplaced date is a fact to act on, not a failure. */
.vendor-date-card--unplaced {
  border-left-color: var(--mm-text-muted);
  background: var(--mm-white);
}

.vendor-date-card-date {
  font-family: 'Merge One', sans-serif;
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

/* A link on its own line. It sat inline after the placement, which in the drawer's width nearly
   always wrapped it to a line of its own, indented by the margin that was meant to part it from
   the text before it. */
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
