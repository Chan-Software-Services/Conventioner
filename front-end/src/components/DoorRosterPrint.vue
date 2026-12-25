<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import EmailAddress from '@/components/EmailAddress.vue';
import { getFormattedDate, getFormattedTimestamp, plural } from '@/utils/utils';

export interface PrintedRow {
  key: string;
  email: string;
  name: string;
  business?: string;
  table: string;
  here: string | null;
}

const props = defineProps<{
  marketName: string;
  date: string;
  expected: number;
  seated: PrintedRow[];
  unseated: PrintedRow[];
  unseatedHeading: string;
}>();

const dateInWords = computed(() => getFormattedDate(props.date) ?? props.date);

const printedAt = ref(new Date());
function stamp(): void {
  printedAt.value = new Date();
}
onMounted(() => window.addEventListener('beforeprint', stamp));
onUnmounted(() => window.removeEventListener('beforeprint', stamp));

const lists = computed(() =>
  [
    { key: 'seated', heading: '', rows: props.seated },
    { key: 'unseated', heading: props.unseatedHeading, rows: props.unseated },
  ].filter((list) => list.rows.length > 0),
);
</script>

<template>
  <Teleport to="body">
    <section class="door-roster-print" data-testid="attendance-print-sheet">
      <header class="print-head">
        <h1 class="print-market" data-testid="attendance-print-market">{{ marketName }}</h1>
        <p class="print-day">
          <span data-testid="attendance-print-date">{{ dateInWords }}</span>
          <span class="print-count" data-testid="attendance-print-count">{{
            plural(expected, 'vendor', 'vendors')
          }}</span>
        </p>
        <p class="print-printed" data-testid="attendance-print-printed">
          Printed {{ getFormattedTimestamp(printedAt.toISOString()) }}
        </p>
      </header>
      <template v-for="list in lists" :key="list.key">
        <h2
          v-if="list.heading"
          class="print-heading"
          data-testid="attendance-print-unseated-heading"
        >
          {{ list.heading }}
        </h2>
        <table class="print-table">
          <thead>
            <tr>
              <th scope="col" class="print-col-table">Table</th>
              <th scope="col">Vendor</th>
              <th scope="col" class="print-col-here">Checked in</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in list.rows"
              :key="row.key"
              data-testid="attendance-print-row"
              :data-vendor="row.email"
            >
              <td data-testid="attendance-print-table">{{ row.table }}</td>
              <td>
                <span class="print-name" data-testid="attendance-print-name"
                  ><EmailAddress :words="row.name || row.email"
                /></span>
                <span
                  v-if="row.business"
                  class="print-business"
                  data-testid="attendance-print-business"
                  >{{ row.business }}</span
                >
                <span v-if="row.name" class="print-email" data-testid="attendance-print-email"
                  ><EmailAddress :words="row.email"
                /></span>
              </td>
              <td data-testid="attendance-print-here">
                <template v-if="row.here">{{ row.here }}</template>
                <span v-else class="print-box" data-testid="attendance-print-box"></span>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.door-roster-print {
  display: none;
}

@media print {
  .door-roster-print {
    display: block;
    color: var(--mm-black);
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 11pt;
  }

  .print-head {
    margin-bottom: var(--space-4);
  }

  .print-market {
    margin: 0;
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 20pt;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .print-day {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: var(--space-1) 0 0;
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 14pt;
  }

  .print-day > span {
    font-weight: 600;
  }

  .print-printed {
    margin: var(--space-1) 0 0;
    color: var(--mm-text-muted);
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 10pt;
  }

  .print-heading {
    margin: var(--space-6) 0 var(--space-2);
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 13pt;
    font-weight: 600;
  }

  .print-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  .print-table th,
  .print-table td {
    padding: var(--space-2);
    border-bottom: 1px solid var(--mm-border);
    text-align: start;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  .print-table th {
    border-bottom-color: var(--mm-black);
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 10pt;
    font-weight: 600;
  }

  .print-table tr {
    break-inside: avoid;
  }

  .print-col-table {
    width: 30%;
  }

  .print-col-here {
    width: 28%;
  }

  .print-table td:first-child {
    font-variant-numeric: tabular-nums;
  }

  .print-name,
  .print-name :deep(*) {
    font-weight: 600;
  }

  .print-name {
    display: block;
  }

  .print-business,
  .print-email {
    display: block;
    color: var(--mm-text-muted);
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 10pt;
  }

  .print-box {
    display: inline-block;
    width: 0.5cm;
    height: 0.5cm;
    border: 1.5pt solid var(--mm-black);
  }
}
</style>

<style>
@media print {
  @page {
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- the sheet's own margin, in print's units, not the screen's spacing */
    margin: 1.5cm;
  }

  body:has(> .door-roster-print):not(:has(> .door-code)) > :not(.door-roster-print) {
    display: none !important;
  }
}
</style>
