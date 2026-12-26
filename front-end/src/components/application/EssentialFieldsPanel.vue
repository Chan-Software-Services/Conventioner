<script setup lang="ts">
import { computed } from 'vue';
import type { EssentialFormOptions } from '@/assets/types/datatypes';
import {
  AVAILABLE_DATES_LABEL,
  BUSINESS_NAME_LABEL,
  FULL_NAME_LABEL,
  MAX_DATES_LABEL,
  PREFERRED_NAME_LABEL,
  REQUEST_KEY,
  REQUEST_LABEL,
  SECTION_RANKING_KEY,
  SECTION_RANKING_LABEL,
  TABLE_TYPE_RANKING_LABEL,
  TABLE_CHOICES,
  TABLE_CHOICE_LABEL,
  TABLE_SHARE_EMAIL_LABEL,
  TIER_PREFERENCE_LABEL,
  formattedEssentialDate,
} from '@/utils/essentialFields';

const props = withDefaults(
  defineProps<{
    options: EssentialFormOptions;
    locked?: boolean;
    editable?: boolean;
    forApplicants?: boolean;
  }>(),
  { forApplicants: true },
);

const notYet = computed(() =>
  props.forApplicants ? 'this question is hidden from applicants' : 'the import does not read this',
);
const doesNot = computed(() =>
  props.forApplicants
    ? 'This market does not ask applicants'
    : "This market's import reads no column",
);

const emit = defineEmits<{ (e: 'toggleUnasked', key: string, unasked: boolean): void }>();

function asks(key: string): boolean {
  return !(props.options.unasked ?? []).includes(key);
}
</script>

<template>
  <div class="essential-panel" data-testid="essential-fields-panel">
    <div class="essential-panel-header">
      <p class="essential-panel-note">
        {{
          forApplicants
            ? 'Every application form asks these'
            : "Every market needs these answers, each read from a column of your Google Form's responses when you import"
        }}
        - the table allocation reads them directly, so they cannot be removed. What they offer comes
        from your market plan{{ locked ? ' and is frozen with the rest of the form' : '' }}.
      </p>
      <span class="essential-badge" data-testid="essential-fields-badge">Always included</span>
    </div>

    <div class="essential-item" data-testid="essential-item-email">
      <div class="essential-item-header">
        <span class="essential-item-label">Email</span>
        <span class="essential-type-badge">{{ forApplicants ? 'sign-in' : 'address' }}</span>
      </div>
      <p class="essential-item-detail">
        {{
          forApplicants
            ? 'Collected when the applicant signs in; every notification goes there.'
            : "Read from your Google Form's email column; it is how one vendor is told from another."
        }}
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-full-name">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ FULL_NAME_LABEL }}</span>
        <span class="essential-type-badge">text</span>
      </div>
      <p class="essential-item-detail">Required. The name the vendor goes by officially.</p>
    </div>

    <div class="essential-item" data-testid="essential-item-preferred-name">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ PREFERRED_NAME_LABEL }}</span>
        <span class="essential-type-badge">text</span>
      </div>
      <p class="essential-item-detail">
        Optional. What they would like to be called, shown on lists and beside their table.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-business-name">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ BUSINESS_NAME_LABEL }}</span>
        <span class="essential-type-badge">text</span>
      </div>
      <p class="essential-item-detail">
        Optional. The name they trade under, shown under their name on Attendance.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-available-dates">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ AVAILABLE_DATES_LABEL }}</span>
        <span class="essential-type-badge">pick dates</span>
      </div>
      <div v-if="options.dates.length" class="essential-chips">
        <span
          v-for="date in options.dates"
          :key="date"
          class="essential-chip"
          data-testid="essential-date-chip"
        >
          {{ formattedEssentialDate(date) }}
        </span>
      </div>
      <p v-else class="essential-item-warning" data-testid="essential-dates-empty">
        No market dates yet - {{ notYet }} until you add dates under Market Setup.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-max-dates">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ MAX_DATES_LABEL }}</span>
        <span class="essential-type-badge">number</span>
      </div>
      <p class="essential-item-detail">
        {{
          options.dates.length
            ? `A number from 1 to ${options.dates.length} - how many of their available dates the
          vendor actually wants.`
            : 'Asked alongside the dates once your market has them.'
        }}
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-tier-preference">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ TIER_PREFERENCE_LABEL }}</span>
        <span class="essential-type-badge">pick tiers</span>
      </div>
      <div v-if="options.tiers.length" class="essential-chips">
        <span
          v-for="tier in options.tiers"
          :key="tier"
          class="essential-chip"
          data-testid="essential-tier-chip"
        >
          {{ tier }}
        </span>
      </div>
      <p v-else class="essential-item-warning" data-testid="essential-tiers-empty">
        No tiers yet - {{ notYet }} until your market plan defines tiers under Market Setup.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-table-choice">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ TABLE_CHOICE_LABEL }}</span>
        <span class="essential-type-badge">choice</span>
      </div>
      <div class="essential-chips">
        <span
          v-for="choice in TABLE_CHOICES"
          :key="choice.value"
          class="essential-chip"
          data-testid="essential-table-choice-chip"
        >
          {{ choice.label }}
        </span>
      </div>
      <p class="essential-item-detail">
        Fixed options - a table seats two, so this is how it can be occupied, not something your
        plan configures.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-table-share-email">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ TABLE_SHARE_EMAIL_LABEL }}</span>
        <span class="essential-type-badge">optional</span>
      </div>
      <p class="essential-item-detail">
        Optional. An applicant who names a partner is assigned to the same table as them when
        possible; one who leaves it blank may be paired with anyone else sharing.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-section-ranking">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ SECTION_RANKING_LABEL }}</span>
        <span class="essential-type-badge">ranking</span>
      </div>
      <p
        v-if="!asks(SECTION_RANKING_KEY)"
        class="essential-item-detail"
        data-testid="essential-section-not-asked"
      >
        {{ doesNot }} for a section ranking, so every vendor is treated equally on it. Vendors are
        still assigned in sections; nobody states a preference.
      </p>
      <div v-else-if="options.sections.length" class="essential-chips">
        <span
          v-for="(section, index) in options.sections"
          :key="section"
          class="essential-chip"
          data-testid="essential-section-chip"
        >
          <span class="essential-chip-rank">{{ index + 1 }}</span>
          {{ section }}
        </span>
      </div>
      <p
        v-else-if="asks(SECTION_RANKING_KEY)"
        class="essential-item-warning"
        data-testid="essential-sections-empty"
      >
        No sections yet - {{ notYet }} until your market plan defines sections (Market Setup or the
        floorplan editor).
      </p>
      <label v-if="editable" class="essential-asks-toggle" data-testid="essential-asks-section">
        <input
          type="checkbox"
          :checked="asks(SECTION_RANKING_KEY)"
          @change="emit('toggleUnasked', SECTION_RANKING_KEY, asks(SECTION_RANKING_KEY))"
        />
        Ask this
      </label>
    </div>

    <div class="essential-item" data-testid="essential-item-table-type-ranking">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ TABLE_TYPE_RANKING_LABEL }}</span>
        <span class="essential-type-badge">ranking</span>
      </div>
      <div v-if="options.tableTypes.length > 1" class="essential-chips">
        <span
          v-for="(tableType, index) in options.tableTypes"
          :key="tableType"
          class="essential-chip"
          data-testid="essential-table-type-chip"
        >
          <span class="essential-chip-rank">{{ index + 1 }}</span>
          {{ tableType }}
        </span>
      </div>
      <p v-else class="essential-item-warning" data-testid="essential-table-types-stubbed">
        Every table is the same type for now, so no vendor ranks them. This question appears once a
        floorplan gives your market more than one table type.
      </p>
    </div>

    <div class="essential-item" data-testid="essential-item-request">
      <div class="essential-item-header">
        <span class="essential-item-label">{{ REQUEST_LABEL }}</span>
        <span class="essential-type-badge">text</span>
      </div>
      <p v-if="asks(REQUEST_KEY)" class="essential-item-detail">
        Optional. An extra chair, an outlet, anything else they need - shown beside their name in
        review, on Vendors and at the door.
      </p>
      <p v-else class="essential-item-detail" data-testid="essential-request-not-asked">
        {{ doesNot }} for what else a vendor needs.
      </p>
      <label v-if="editable" class="essential-asks-toggle" data-testid="essential-asks-request">
        <input
          type="checkbox"
          :checked="asks(REQUEST_KEY)"
          @change="emit('toggleUnasked', REQUEST_KEY, asks(REQUEST_KEY))"
        />
        Ask this
      </label>
    </div>
  </div>
</template>

<style scoped>
.essential-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid color-mix(in srgb, var(--mm-green) 16%, transparent);
  border-radius: var(--radius-card);
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
}

.essential-panel-header {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.essential-badge {
  font-size: var(--text-xs);
  background: var(--mm-green);
  color: var(--mm-white);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
  white-space: nowrap;
}

.essential-panel-note {
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-green);
  margin: 0;
}

.essential-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border: 1px solid color-mix(in srgb, var(--mm-green) 16%, transparent);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.essential-item-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.essential-item-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  flex: 1;
  min-width: 0;
}

.essential-type-badge {
  font-size: var(--text-xs);
  background: var(--mm-beige);
  color: var(--mm-black);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
  white-space: nowrap;
}

.essential-item-detail {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin: 0;
}

.essential-chips {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.essential-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--text-xs);
  color: var(--mm-black);
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--mm-green) 16%, transparent);
  border-radius: var(--radius-card);
  padding: var(--space-hairline) var(--space-2);
}

.essential-chip-rank {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--mm-green);
  color: var(--mm-white);
  font-size: var(--text-xs);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.essential-item-warning {
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-yellow-on-tint);
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  padding: var(--space-1) var(--space-2);
  margin: 0;
}
.essential-asks-toggle {
  align-self: flex-end;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--text-xs);
  color: color-mix(in srgb, var(--mm-black) 66%, transparent);
}
</style>
