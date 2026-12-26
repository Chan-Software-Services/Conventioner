<script setup lang="ts">
import { computed } from 'vue';
import { IntakeMode } from '@/assets/types/datatypes';
import { useApplicationStore } from '@/stores/application';
import { checkInSection, noVendorAtThisAddress, statusHeadline } from '@/utils/vendorPage';
import { calendarToday } from '@/utils/marketGuide';
import { seatLine } from '@/utils/applicantOutcome';
import { getTimestampDate } from '@/utils/utils';

const store = useApplicationStore();

const application = computed(() => store.application);
const headline = computed(() => statusHeadline(application.value));
const hasATable = computed(() => application.value?.outcome === 'has_a_table');
const seatsListedHere = computed(
  () =>
    !store.page || checkInSection(store.page, application.value, calendarToday()).mode === 'none',
);
const submittedAt = computed(() =>
  application.value?.submittedAt && store.page?.intakeMode === IntakeMode.Form
    ? getTimestampDate(application.value.submittedAt)
    : null,
);
const noVendor = computed(() =>
  !application.value && store.page?.intakeMode === IntakeMode.Csv
    ? noVendorAtThisAddress(store.page.marketName)
    : null,
);
</script>

<template>
  <div
    v-if="application && headline"
    class="status-card"
    :class="hasATable ? 'status-card--table' : 'status-card--neutral'"
    data-testid="vendor-page-status"
  >
    <span class="status-label">{{ headline }}</span>
    <span v-if="submittedAt" class="status-date" data-testid="vendor-page-submitted-at">
      Submitted {{ submittedAt }}
    </span>
    <ul
      v-if="seatsListedHere && application.seats?.length"
      class="status-seats"
      data-testid="vendor-page-seats"
    >
      <li v-for="seat in application.seats" :key="seat.date">{{ seatLine(seat) }}</li>
    </ul>
  </div>
  <p v-else-if="noVendor" class="status-none" data-testid="vendor-page-no-vendor">
    {{ noVendor }}
  </p>
</template>

<style scoped>
.status-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-6);
  border-radius: var(--radius-card);
}

.status-card--neutral {
  background: var(--mm-chip-informational);
  border: 1px solid var(--mm-blue);
  color: var(--mm-blue);
}

.status-card--table {
  background: var(--mm-chip-positive);
  border: 1px solid var(--mm-green);
  color: var(--mm-text-green);
}

.status-label {
  font-size: var(--text-lg);
  font-family: var(--font-display);
}

.status-date {
  font-size: var(--text-xs);
}

.status-none {
  margin: 0;
  background: var(--mm-chip-informational);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  padding: var(--space-4);
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-blue);
}

.status-seats {
  margin: var(--space-2) 0 0;
  padding-left: var(--space-6);
  font-size: var(--text-sm);
}
</style>
