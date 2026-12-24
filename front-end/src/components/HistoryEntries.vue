<script setup lang="ts">
import { computed, onMounted, onUpdated, ref } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import EmailAddress from '@/components/EmailAddress.vue';
import {
  entryChanges,
  entryDay,
  entryParts,
  entryWhen,
  soleColumn,
  type HistoryContext,
  type MarketHistoryEntry,
} from '@/utils/marketHistory';

const props = withDefaults(
  defineProps<{
    entries: MarketHistoryEntry[];
    testid: string;
    context?: HistoryContext;
    vendorLink?: (email: string) => RouteLocationRaw;
    openVendor?: (email: string) => void;
  }>(),
  {
    context: () => ({}),
    vendorLink: undefined,
    openVendor: undefined,
  },
);

const ownVendor = computed(() => props.context.own ?? '');

const opened = ref<Set<string>>(new Set());

function openInPlace(event: MouseEvent, email: string) {
  if (!props.openVendor) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  props.openVendor(email);
}

function toggle(id: string) {
  const now = new Set(opened.value);
  if (now.has(id)) now.delete(id);
  else now.add(id);
  opened.value = now;
}

const changesOf = (entry: MarketHistoryEntry) => entryChanges(entry, props.context);

function valueColumns(entry: MarketHistoryEntry): string[] {
  const sole = soleColumn(entry, changesOf(entry).changed);
  return sole ? [sole] : ['Before', 'After'];
}

const FIELD_MOST_REM = 12;
const FIELD_MOST_SHARE = 1 / 3;
const list = ref<HTMLOListElement | null>(null);
const fieldWidth = ref('');

function measureFields() {
  const names = list.value?.querySelectorAll<HTMLElement>('.history-field-name') ?? [];
  const cell = names[0]?.parentElement;
  if (!cell) {
    fieldWidth.value = '';
    return;
  }
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const table = cell.closest('table')?.getBoundingClientRect().width ?? 0;
  const most = FIELD_MOST_REM * rem;
  let widest = 0;
  for (const name of names) widest = Math.max(widest, Math.min(naturalWidth(name), most));
  const style = getComputedStyle(cell);
  const chrome =
    parseFloat(style.paddingLeft) +
    parseFloat(style.paddingRight) +
    parseFloat(style.borderLeftWidth) +
    parseFloat(style.borderRightWidth);
  const column = Math.min(widest + (chrome || 0), table ? table * FIELD_MOST_SHARE : Infinity);
  const next = widest ? `${Math.floor(column)}px` : '';
  if (fieldWidth.value !== next) fieldWidth.value = next;
}
let measuring: CanvasRenderingContext2D | null | undefined;
function naturalWidth(name: HTMLElement): number {
  if (measuring === undefined) {
    try {
      measuring = document.createElement('canvas').getContext('2d');
    } catch {
      measuring = null;
    }
  }
  if (!measuring) return name.getBoundingClientRect().width;
  const style = getComputedStyle(name);
  measuring.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return measuring.measureText(name.textContent ?? '').width;
}

onMounted(measureFields);
onUpdated(measureFields);
</script>

<template>
  <ol
    ref="list"
    class="history-list"
    :style="fieldWidth ? { '--history-field-width': fieldWidth } : undefined"
  >
    <li
      v-for="entry in entries"
      :key="entry.id"
      class="history-entry"
      :data-action="entry.action"
      :data-testid="`${testid}-entry`"
    >
      <p v-if="context.dayLeads" class="history-day" :data-testid="`${testid}-day`">
        {{ entryDay(entry) }}
      </p>
      <p class="history-what" :data-testid="`${testid}-sentence`">
        <template v-for="(part, index) in entryParts(entry, context)" :key="index">
          <EmailAddress v-if="part.kind === 'text'" :words="part.text" />
          <span
            v-else-if="ownVendor && part.email.toLowerCase() === ownVendor"
            class="history-vendor-self"
            :data-testid="`${testid}-own-vendor`"
            ><EmailAddress :words="part.name || part.email"
          /></span>
          <component
            :is="vendorLink ? RouterLink : 'span'"
            v-else
            :to="vendorLink ? vendorLink(part.email) : undefined"
            v-on="
              openVendor
                ? { clickCapture: (event: MouseEvent) => openInPlace(event, part.email) }
                : {}
            "
            :class="{ 'history-vendor': vendorLink }"
            :data-testid="`${testid}-vendor-link`"
            ><EmailAddress :words="part.name || part.email" /><template v-if="part.name"
              >{{ ' ' }}<span class="history-email"><EmailAddress :words="part.email" /></span
            ></template>
          </component>
        </template>
      </p>
      <div class="history-meta">
        <span class="history-when" :data-testid="`${testid}-when`">{{ entryWhen(entry) }}</span>
        <button
          type="button"
          class="history-toggle"
          :aria-expanded="opened.has(entry.id)"
          :aria-controls="`${testid}-changes-${entry.id}`"
          :data-testid="`${testid}-toggle`"
          @click="toggle(entry.id)"
        >
          {{ opened.has(entry.id) ? 'Hide before and after' : 'Before and after' }}
        </button>
      </div>
      <div
        v-if="opened.has(entry.id)"
        :id="`${testid}-changes-${entry.id}`"
        class="history-changes"
        :data-testid="`${testid}-changes`"
      >
        <table v-if="changesOf(entry).changed.length" class="history-table">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th v-for="column in valueColumns(entry)" :key="column" scope="col">
                {{ column }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in changesOf(entry).changed" :key="row.field">
              <th scope="row">
                <span class="history-field-name"><EmailAddress :words="row.field" /></span>
              </th>
              <td
                v-for="(side, s) in valueColumns(entry).length === 1
                  ? [row.after]
                  : [row.before, row.after]"
                :key="s"
              >
                <template v-if="row.hanging">
                  <span
                    v-for="(line, i) in side.split('\n')"
                    :key="i"
                    class="history-line"
                    :data-testid="`${testid}-line`"
                    >{{ line }}</span
                  >
                </template>
                <EmailAddress v-else :words="side" />
              </td>
            </tr>
          </tbody>
        </table>
        <dl v-if="changesOf(entry).recorded.length" class="history-recorded">
          <template v-for="row in changesOf(entry).recorded" :key="row.field">
            <dt>{{ row.field }}</dt>
            <dd><EmailAddress :words="row.value" /></dd>
          </template>
        </dl>
        <p
          v-if="!changesOf(entry).changed.length && !changesOf(entry).recorded.length"
          class="history-note"
        >
          Nothing more was recorded about this change.
        </p>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.history-list {
  --history-field-width: 22%;
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.history-entry {
  padding: var(--space-2) 0;
}

.history-day {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-black);
}

.history-what {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.history-vendor {
  color: var(--mm-green);
  text-decoration: underline;
}

.history-vendor-self {
  font-weight: 600;
}

.history-email {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.history-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  margin-top: var(--space-hairline);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.history-toggle {
  --focus-border-offset: var(--focus-border-width);
  min-height: var(--target-min);
  padding: 0;
  border: 0;
  background: none;
  color: var(--mm-green);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.history-changes {
  margin-top: var(--space-2);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.history-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-xs);
  table-layout: fixed;
}

.history-table th,
.history-table td {
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--mm-border);
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}

.history-table td {
  white-space: pre-line;
}

.history-line {
  display: block;
  padding-left: var(--space-3);
  text-indent: calc(-1 * var(--space-3));
}

.history-table thead th:first-child {
  width: var(--history-field-width);
}

.history-table tbody th {
  overflow-wrap: normal;
}

.history-table thead th {
  color: var(--mm-text-muted);
  font-weight: 400;
}

.history-table tbody th {
  font-weight: 600;
  color: var(--mm-black);
}

.history-recorded {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-1) var(--space-3);
  margin: 0;
  font-size: var(--text-xs);
}

.history-recorded dt {
  color: var(--mm-text-muted);
}

.history-recorded dd {
  margin: 0;
  color: var(--mm-black);
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.history-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
