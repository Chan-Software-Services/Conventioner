<script setup lang="ts">
/**
 * A list of history entries, newest first: each a sentence, when it happened, and its before and
 * after behind a toggle. Manage market's History (`MarketHistory.vue`, E40/F01/S03) and Manage
 * organization's (`OrganizationHistory.vue`, E40/F02/S01) both draw their entries with it, so the
 * two read alike; each reads its own pages and says when it has none.
 */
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
    /** The prefix of every test id: `market-history`, `org-history`. */
    testid: string;
    /** What the entries' words are given: the vendors' names, the table's rows, the market's path,
     * its questions and form, the vendor whose own history this is, in their drawer, who is named by
     * name alone, as text, and whether the market day leads each entry, on a line above its sentence. */
    context?: HistoryContext;
    /** Where a vendor named in an entry opens; without it a vendor is drawn as text. */
    vendorLink?: (email: string) => RouteLocationRaw;
    /**
     * Opens a vendor named in an entry where the list stands, in place of following `vendorLink`:
     * the vendor drawer's History tab on the page `vendorLink` leads to anyway. The name stays a link
     * to `vendorLink`, for a new tab.
     */
    openVendor?: (email: string) => void;
  }>(),
  {
    context: () => ({}),
    vendorLink: undefined,
    openVendor: undefined,
  },
);

/** The vendor whose own history this is, if it is one. */
const ownVendor = computed(() => props.context.own ?? '');

const opened = ref<Set<string>>(new Set());

/** A plain click opens the vendor in place; a click meant for a new tab or window is the link's. */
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

/** The value columns an entry's table draws: Before and After, or the one an arrival needs. */
function valueColumns(entry: MarketHistoryEntry): string[] {
  const sole = soleColumn(entry, changesOf(entry).changed);
  return sole ? [sole] : ['Before', 'After'];
}

/**
 * One Field width for the whole list, so the value columns line up down it: the column as wide as
 * the widest name of any table open, a name counted at 12rem at most, and the column itself, its
 * padding and border included, never wider than a third of the table, so in the narrow drawer a
 * long name wraps rather than squeezing every value beside it.
 */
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
/** A name's width on one line, whatever the column it sits in has wrapped it to: from its text in
 * its own font, or, where nothing can measure text (a test's DOM), from its box. */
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
      <!-- An address in the sentence, who made the change or whose share it was, breaks, if at
           all, only before its "@" or a dot, as the table's do (T181). -->
      <p class="history-what" :data-testid="`${testid}-sentence`">
        <template v-for="(part, index) in entryParts(entry, context)" :key="index">
          <EmailAddress v-if="part.kind === 'text'" :words="part.text" />
          <!-- The drawer's head names them with their address, so here the name is enough. -->
          <span
            v-else-if="ownVendor && part.email.toLowerCase() === ownVendor"
            class="history-vendor-self"
            :data-testid="`${testid}-own-vendor`"
            ><EmailAddress :words="part.name || part.email"
          /></span>
          <!-- Opened in place, the click is caught on its way down, before the link's own: a
               prevented click is one RouterLink does not follow. -->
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
                <!-- A field may be a vendor's address, a check's or a run's row: it breaks, if at
                     all, only before its "@" or a dot, as the values do (T137 review note 7). -->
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
                <!-- An address breaks, if at all, only before its "@" or a dot. -->
                <EmailAddress v-else :words="side" />
              </td>
            </tr>
          </tbody>
        </table>
        <dl v-if="changesOf(entry).recorded.length" class="history-recorded">
          <template v-for="row in changesOf(entry).recorded" :key="row.field">
            <dt>{{ row.field }}</dt>
            <!-- A value may hold addresses, a selection's reviewers: each breaks, if at all, only
                 before its "@" or a dot, as the table's do. -->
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
  /* Until a table is open and measured; `measureFields` sets it on the list. */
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

/* The drawer's own vendor, named in their own history: no link to where the reader already is. */
.history-vendor-self {
  font-weight: 600;
}

/* The address beside the name, muted, so the line still reads as a sentence. */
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

/* One Field width for the whole list (`--history-field-width`, the widest name of any open table,
   the column at most a third of the table, its padding and border included), so Before and After,
   halves of the rest, line up down it. An entry whose every Before is "none" draws its one value across the rest. */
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

/* Every value keeps its line breaks: a price group's prices and each of its conditions
   (`groupText`), and as well a vendor note's lines and an Update info answer's, which ran into one
   before and now read as the drawer shows them. Runs of spaces still collapse. */
.history-table td {
  white-space: pre-line;
}

/* A row whose lines hang (a price group's prices, then each condition): a line that wraps goes on
   indented under itself, so its tail never reads as a line of its own. */
.history-line {
  display: block;
  padding-left: var(--space-3);
  text-indent: calc(-1 * var(--space-3));
}

/* The field's name is a few words; the values beside it are what is read. */
.history-table thead th:first-child {
  width: var(--history-field-width);
}

/* A name wraps only where it is wider than the list's Field column, which is as wide as the widest
   name up to its cap (`measureFields`): an organizer's long question, or a long name in the drawer. */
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

/* A value keeps its line breaks, as the table's do: a kept answer of several lines, and what the
   vendor wrote under it. */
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
