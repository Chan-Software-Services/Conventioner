<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import ColumnChecklist from '@/components/ColumnChecklist.vue';
import FilterToggles from '@/components/FilterToggles.vue';
import OrderedList from '@/components/OrderedList.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import SearchPicker, { type PickerOption } from '@/components/SearchPicker.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import { getFormattedDate } from '@/utils/utils';
import {
  chosenColumns,
  columnGroups,
  exportFiltersSummary,
  exportSearchLabel,
  exportSummary,
  tickedColumn,
  type ExportColumn,
  type ExportFilters,
  type ExportOffered,
  type ExportPreview,
} from '@/utils/vendorExport';

const props = defineProps<{
  open: boolean;
  offered: ExportOffered | null;
  preview: ExportPreview | null;
  previewError: string;
  error: string;
  busy: boolean;
}>();

const filters = defineModel<ExportFilters>('filters', { required: true });
const order = defineModel<ExportColumn[]>('order', { required: true });

const emit = defineEmits<{ close: []; download: [] }>();

const groups = computed(() => (props.offered ? columnGroups(props.offered) : []));
const placed = computed(() => filters.value.placed === 'placed');
const summary = computed(() =>
  props.preview ? exportSummary(props.preview.count, order.value.length) : '',
);

const filtersSummary = computed(() =>
  props.offered ? exportFiltersSummary(filters.value, props.offered) : '',
);

const statuses = computed({
  get: () => filters.value.statuses as string[],
  set: (ids) => (filters.value.statuses = ids as ExportFilters['statuses']),
});
const discord = computed({
  get: () => filters.value.discord as string[],
  set: (ids) => (filters.value.discord = ids as ExportFilters['discord']),
});

const ANSWERS_DRAWN = 50;

const answerPickers = computed(() =>
  (props.offered?.questions ?? []).map((question) => ({
    key: question.key,
    label: question.label,
    groups: [{ options: question.options.map((value) => ({ value, label: value })) }],
  })),
);

const findsByLabel = (option: PickerOption, words: string) =>
  option.label.toLowerCase().includes(words.toLowerCase());

function setAnswers(key: string, chosen: string | string[]): void {
  filters.value.answers[key] = chosen as string[];
}

function keepEnterFromTheForm(event: KeyboardEvent): void {
  const { target } = event;
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
    event.preventDefault();
  }
}

const columnKey = (column: ExportColumn) => column.id;
const columnLabel = (column: ExportColumn) => column.label;

const chosen = computed(() => chosenColumns(order.value));

function tick(column: ExportColumn, ticked: boolean): void {
  order.value = tickedColumn(order.value, column, ticked);
}

const dialog = ref<InstanceType<typeof AppDialog> | null>(null);
const cartEl = ref<HTMLElement | null>(null);
const filtersToggle = ref<HTMLElement | null>(null);
const firstRows = ref<HTMLElement | null>(null);

const cartOpen = ref(false);
const filtersOpen = ref(false);

watch(
  () => props.open,
  () => {
    cartOpen.value = false;
    filtersOpen.value = false;
  },
);

async function showOrHideTheFile(): Promise<void> {
  cartOpen.value = !cartOpen.value;
  if (!cartOpen.value) return;
  await nextTick();
  firstRows.value?.scrollIntoView?.({ block: 'start' });
}

async function removeColumn(column: ExportColumn, at: number): Promise<void> {
  order.value = tickedColumn(order.value, column, false);
  await nextTick();
  const buttons = cartEl.value?.querySelectorAll<HTMLElement>('[data-cart-remove]');
  const next = buttons?.[at] ?? buttons?.[at - 1];
  if (next) next.focus();
  else void dialog.value?.focusInside();
}

watch(
  () => props.offered,
  async (now, was) => {
    if (!now || was) return;
    await nextTick();
    if (document.activeElement?.matches('[data-testid="vendor-export-cancel-button"]')) {
      filtersToggle.value?.focus();
    }
  },
);
</script>

<template>
  <AppDialog
    ref="dialog"
    :open="open"
    title="Export vendors"
    testid="vendor-export"
    size="broad"
    scroll="body"
    anchored
    :confirm-label="busy ? 'Downloading…' : 'Download CSV'"
    :confirm-disabled="busy || !offered || !order.length"
    :close-disabled="busy"
    :error="error"
    @close="emit('close')"
    @submit="emit('download')"
  >
    <p class="export-note">
      A CSV for a Google Sheet, one row per vendor. It starts from what the page shows.
    </p>

    <p v-if="!offered && !previewError" class="export-loading">Loading…</p>

    <template v-if="offered">
      <section class="export-section" aria-labelledby="vendor-export-which-title">
        <div class="export-which">
          <div class="export-which__said">
            <h3 id="vendor-export-which-title" class="export-legend">Which vendors</h3>
            <p class="export-which__words" data-testid="vendor-export-filters-summary">
              {{ filtersSummary }}
            </p>
          </div>
          <button
            ref="filtersToggle"
            type="button"
            class="btn btn--secondary btn--compact export-which__toggle"
            :aria-expanded="filtersOpen ? 'true' : 'false'"
            :aria-controls="filtersOpen ? 'vendor-export-filters' : undefined"
            data-testid="vendor-export-filters-toggle"
            @click="filtersOpen = !filtersOpen"
          >
            {{ filtersOpen ? 'Hide the filters' : 'Show the filters' }}
          </button>
        </div>

        <div
          v-if="filtersOpen"
          id="vendor-export-filters"
          class="export-filters"
          data-testid="vendor-export-filters"
          @keydown.enter="keepEnterFromTheForm"
        >
          <div class="export-fields">
            <div class="export-field">
              <label class="field-label" for="vendor-export-search">
                {{ exportSearchLabel(filters) }}
              </label>
              <input
                id="vendor-export-search"
                v-model="filters.search"
                type="search"
                autocomplete="off"
                spellcheck="false"
                class="field"
                name="vendor-export-search"
                data-testid="vendor-export-search"
              />
            </div>

            <div v-if="offered.paymentStates.length" class="export-field">
              <label class="field-label" for="vendor-export-payment">Payment</label>
              <select
                id="vendor-export-payment"
                v-model="filters.payment"
                class="field field--select"
                data-testid="vendor-export-payment"
              >
                <option value="">Paid or not</option>
                <option v-for="state in offered.paymentStates" :key="state.id" :value="state.id">
                  {{ state.label }}
                </option>
              </select>
            </div>

            <div class="export-field">
              <label class="field-label" for="vendor-export-placed">Assigned</label>
              <select
                id="vendor-export-placed"
                v-model="filters.placed"
                class="field field--select"
                data-testid="vendor-export-placed"
              >
                <option value="">Assigned or not</option>
                <option value="placed">Assigned</option>
                <option value="unplaced">Not assigned</option>
              </select>
            </div>

            <div v-if="filters.placed" class="export-field">
              <label class="field-label" for="vendor-export-date">On</label>
              <select
                id="vendor-export-date"
                v-model="filters.date"
                class="field field--select"
                data-testid="vendor-export-date"
              >
                <option value="">Any date</option>
                <option v-for="date in offered.dates" :key="date" :value="date">
                  {{ getFormattedDate(date) }}
                </option>
              </select>
            </div>

            <template v-if="placed">
              <div class="export-field">
                <label class="field-label" for="vendor-export-section">Section</label>
                <select
                  id="vendor-export-section"
                  v-model="filters.section"
                  class="field field--select"
                  data-testid="vendor-export-section"
                >
                  <option value="">Any section</option>
                  <option v-for="section in offered.sections" :key="section" :value="section">
                    {{ section }}
                  </option>
                </select>
              </div>
              <div class="export-field">
                <label class="field-label" for="vendor-export-tier">Tier</label>
                <select
                  id="vendor-export-tier"
                  v-model="filters.tier"
                  class="field field--select"
                  data-testid="vendor-export-tier"
                >
                  <option value="">Any tier</option>
                  <option v-for="tier in offered.tiers" :key="tier" :value="tier">
                    {{ tier }}
                  </option>
                </select>
              </div>
              <div class="export-field">
                <label class="field-label" for="vendor-export-size">Table size</label>
                <select
                  id="vendor-export-size"
                  v-model="filters.size"
                  class="field field--select"
                  data-testid="vendor-export-size"
                >
                  <option value="">Any size</option>
                  <option value="full">Full table</option>
                  <option value="half">Half table</option>
                </select>
              </div>
            </template>
          </div>

          <div class="export-toggles">
            <span class="field-label" aria-hidden="true">
              Status <span class="export-hint">(none pressed: any status)</span>
            </span>
            <div class="export-toggles__row">
              <FilterToggles
                v-model="statuses"
                multiple
                :options="offered.statuses"
                label="Status"
                testid="vendor-export-status"
              />
              <label class="export-check">
                <input
                  v-model="filters.mine"
                  type="checkbox"
                  name="vendor-export-mine"
                  data-testid="vendor-export-mine"
                />
                Mine: the follow-ups I own
              </label>
            </div>
          </div>

          <div v-if="offered.discordStates.length" class="export-toggles">
            <span class="field-label" aria-hidden="true">
              Discord <span class="export-hint">(none pressed: any state)</span>
            </span>
            <FilterToggles
              v-model="discord"
              multiple
              :options="offered.discordStates"
              label="Discord"
              testid="vendor-export-discord"
            />
          </div>

          <div v-if="answerPickers.length" class="export-answers">
            <SearchPicker
              v-for="question in answerPickers"
              :key="question.key"
              :model-value="filters.answers[question.key] ?? []"
              multiple
              :groups="question.groups"
              :finds="findsByLabel"
              :cap="ANSWERS_DRAWN"
              :label="question.label"
              placeholder="Any answer"
              none-word="Nothing"
              :testid="`vendor-export-answer-${question.key}`"
              @update:model-value="setAnswers(question.key, $event)"
            />
          </div>
        </div>
      </section>

      <section class="export-section" aria-labelledby="vendor-export-columns-title">
        <h3 id="vendor-export-columns-title" class="export-legend">Columns</h3>
        <ColumnChecklist :groups="groups" :chosen="chosen" @tick="tick" />
      </section>
    </template>

    <template v-if="offered || previewError" #tray>
      <div
        ref="cartEl"
        class="export-cart"
        :class="{ 'export-cart--open': cartOpen }"
        data-testid="vendor-export-cart"
      >
        <div v-if="offered" id="vendor-export-cart-detail" class="export-cart__detail">
          <section class="export-cart__order" aria-labelledby="vendor-export-order-title">
            <h3 id="vendor-export-order-title" class="field-label export-cart__title">
              In the file, in this order
            </h3>
            <p v-if="!order.length" class="export-hint" data-testid="vendor-export-order-none">
              Choose a column to export it.
            </p>
            <OrderedList
              v-model="order"
              :item-key="columnKey"
              :item-label="columnLabel"
              label="In the file, in this order"
              testid="vendor-export-order"
            >
              <template #row="{ item, index }">
                <span class="export-cart__row">
                  <span class="export-cart__label" data-testid="vendor-export-order-label">{{
                    item.label
                  }}</span>
                  <button
                    type="button"
                    class="export-cart__remove"
                    data-cart-remove
                    data-dialog-not-first
                    :data-testid="`vendor-export-remove-${item.id}`"
                    @click="removeColumn(item, index)"
                  >
                    <IconCloseRound aria-hidden="true" />
                    <span class="visually-hidden">Remove {{ item.label }}</span>
                  </button>
                </span>
              </template>
            </OrderedList>
          </section>

          <section
            v-if="
              preview &&
              !previewError &&
              ((order.length && preview.header.length) || !preview.count)
            "
            ref="firstRows"
            class="export-cart__preview"
            aria-labelledby="vendor-export-preview-title"
          >
            <h3 id="vendor-export-preview-title" class="field-label export-cart__title">
              Its first rows
            </h3>
            <p v-if="!preview.count" class="export-hint" data-testid="vendor-export-no-vendor">
              No vendor matches these filters.
            </p>
            <ScrollBox
              v-else
              class="data-table-scroll"
              axis="x"
              label="The file's first rows"
              testid="vendor-export-preview"
            >
              <table class="data-table data-table--one-line export-cart__table">
                <thead>
                  <tr data-testid="vendor-export-preview-header">
                    <th v-for="(label, at) in preview.header" :key="at" scope="col">{{ label }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, at) in preview.rows"
                    :key="at"
                    data-testid="vendor-export-preview-row"
                  >
                    <td v-for="(cell, col) in row" :key="col">{{ cell }}</td>
                  </tr>
                </tbody>
              </table>
            </ScrollBox>
          </section>
        </div>

        <div class="export-cart__bar" data-testid="vendor-export-cart-bar">
          <div class="export-cart__said" aria-live="polite">
            <p
              v-if="previewError"
              class="export-cart__failed"
              data-testid="vendor-export-preview-error"
            >
              {{ previewError }}
            </p>
            <p v-else class="export-cart__summary" data-testid="vendor-export-summary">
              {{ summary }}
            </p>
          </div>
          <button
            v-if="offered"
            type="button"
            class="btn btn--secondary btn--compact export-cart__toggle"
            :aria-expanded="cartOpen ? 'true' : 'false'"
            aria-controls="vendor-export-cart-detail"
            data-testid="vendor-export-cart-toggle"
            @click="showOrHideTheFile"
          >
            {{ cartOpen ? 'Hide the file' : 'Show the file' }}
          </button>
        </div>
      </div>
    </template>
  </AppDialog>
</template>

<style scoped>
.export-note,
.export-loading {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.export-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.export-legend {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.export-which {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
}

.export-which__said {
  flex: 1 1 16rem;
  min-width: 0;
}

.export-which__words {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.export-which__toggle {
  flex: none;
}

.export-filters {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.export-fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
  gap: var(--space-3);
}

.export-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.export-toggles {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.export-toggles__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
}

.export-hint {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--mm-text-muted);
}

.export-check {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.export-answers {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
  gap: var(--space-3);
  align-items: start;
}

.export-cart {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.export-cart__detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: var(--space-4);
  align-items: start;
  min-width: 0;
}

.export-cart__order,
.export-cart__preview {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.export-cart__preview {
  position: sticky;
  top: 0;
  background: var(--mm-white);
}

.export-cart__title {
  margin: 0;
}

.export-cart__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.export-cart__label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.export-cart__remove {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-text-muted);
  cursor: pointer;
}

.export-cart__remove:hover {
  color: var(--mm-black);
}

.export-cart__remove svg {
  width: var(--space-3);
  height: var(--space-3);
}

.export-cart__table :is(th, td) {
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
}

.export-cart__bar {
  position: sticky;
  bottom: 0;
  margin-bottom: calc(-1 * var(--space-2));
  padding-bottom: var(--space-2);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  background: var(--mm-white);
}

.export-cart__said {
  min-width: 0;
}

.export-cart__summary {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-green);
}

.export-cart__failed {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-red);
}

.export-cart__toggle {
  display: none;
}

@media (width <= 640px), (height <= 500px) {
  .export-cart__detail {
    grid-template-columns: minmax(0, 1fr);
  }

  .export-cart__preview {
    position: static;
  }

  .export-cart:not(.export-cart--open) .export-cart__detail {
    display: none;
  }

  .export-cart__toggle {
    display: inline-flex;
  }
}
</style>
