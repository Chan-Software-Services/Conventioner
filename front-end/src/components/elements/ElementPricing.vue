<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import type {
  AnswerCondition,
  PricingObject,
  RejectionQuestion,
  SetupObject,
  TierPrice,
} from '@/assets/types/datatypes';
import ChoiceConditions from '@/components/application/ChoiceConditions.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { brokenCondition } from '@/utils/choiceConditions';
import {
  CURRENCIES,
  EVERYONE_ELSE,
  UNPRICED,
  centsFromText,
  focusedAmountText,
  groupNameProblem,
  groupsOf,
  leftAmountText,
  percentFromText,
  priceText,
  pricingAfterTierChange,
  tierRenamed,
} from '@/utils/pricing';
import { useAmountCaret } from '@/utils/useAmountField';

const props = withDefaults(
  defineProps<{
    setupObject: SetupObject;
    questions?: RejectionQuestion[];
    fixed?: boolean;
  }>(),
  { questions: () => [], fixed: false },
);
const emit = defineEmits<{
  (event: 'update:setupObject', value: SetupObject): void;
  (event: 'held', value: boolean): void;
}>();

const pricing = computed<PricingObject>(() => props.setupObject.pricing ?? UNPRICED);
const captionId = useId();
const groups = computed(() => groupsOf(pricing.value));

const tiers = computed(() => [
  ...new Set(props.setupObject.tiers.map((tier) => tier.name).filter((name) => name.trim())),
]);

function write(next: PricingObject) {
  emit('update:setupObject', { ...props.setupObject, pricing: next });
}

interface Typing<V> {
  text: string;
  before: V;
}

type Row = number | 'else';
const ELSE = 'else' as const;

function rowPrices(row: Row): TierPrice[] {
  return row === ELSE ? pricing.value.everyoneElse : (groups.value[row]?.prices ?? []);
}

function storedCents(row: Row, tier: string): number | null {
  return rowPrices(row).find((price) => price.tier === tier)?.cents ?? null;
}

function withPrice(row: Row, tier: string, cents: number | null): PricingObject {
  const prices = tiers.value.flatMap((name) => {
    const price = name === tier ? cents : storedCents(row, name);
    return price === null ? [] : [{ tier: name, cents: price }];
  });
  if (row === ELSE) return { ...pricing.value, everyoneElse: prices };
  return withGroups(groups.value.map((group, i) => (i === row ? { ...group, prices } : group)));
}

function withGroups(next: PricingObject['groups']): PricingObject {
  return { ...pricing.value, groups: next };
}

const cellKey = (row: Row, tier: string) => JSON.stringify([row, tier]);
const cellOf = (key: string) => JSON.parse(key) as [Row, string];

const cells = ref<Record<string, Typing<number | null>>>({});

const focusedCell = ref<string | null>(null);

function cellText(row: Row, tier: string): string {
  const key = cellKey(row, tier);
  const typing = cells.value[key];
  if (typing) return typing.text;
  const text = priceText(storedCents(row, tier));
  return focusedCell.value === key
    ? focusedAmountText(text)
    : leftAmountText(text, pricing.value.currency);
}

const caret = useAmountCaret();

function onPriceFocused(row: Row, tier: string, event: FocusEvent) {
  focusedCell.value = cellKey(row, tier);
  caret.focused(event.target as HTMLInputElement, cellText(row, tier));
}

function onPrice(row: Row, tier: string, text: string) {
  const key = cellKey(row, tier);
  const before = key in cells.value ? cells.value[key].before : storedCents(row, tier);
  cells.value = { ...cells.value, [key]: { text, before } };
  const cents = centsFromText(text);
  const kept = cents === undefined ? before : cents;
  if (kept !== storedCents(row, tier)) write(withPrice(row, tier, kept));
}

function onPriceLeft(row: Row, tier: string) {
  const key = cellKey(row, tier);
  if (focusedCell.value === key) focusedCell.value = null;
  const typing = cells.value[key];
  if (!typing || centsFromText(typing.text) === undefined) return;
  cells.value = Object.fromEntries(Object.entries(cells.value).filter(([other]) => other !== key));
}

const invalidCells = computed(() =>
  Object.entries(cells.value)
    .filter(([, typing]) => centsFromText(typing.text) === undefined)
    .map(([key]) => key),
);
const isInvalid = (row: Row, tier: string) => invalidCells.value.includes(cellKey(row, tier));

const groupLabels = computed(() =>
  groups.value.map((group, i) => group.name.trim() || `Group ${i + 1}`),
);
const nameProblems = computed(() =>
  groups.value.map((group, i) =>
    groupNameProblem(
      group.name,
      groups.value.map((other) => other.name),
      i,
    ),
  ),
);
const leftNames = ref<Set<number>>(new Set());
const shownNameProblems = computed(() =>
  nameProblems.value.map((problem, i) =>
    problem && (groups.value[i].name.trim() || leftNames.value.has(i)) ? problem : null,
  ),
);
const brokenGroups = computed(() =>
  groups.value.map((group) =>
    group.conditions.some((condition) => brokenCondition(props.questions, condition)),
  ),
);

const naming = ref<number | null>(null);

function addGroup() {
  naming.value = groups.value.length;
  write(withGroups([...groups.value, { name: '', conditions: [], prices: [] }]));
}

watch(
  () => groups.value.length,
  () => {
    if (naming.value === null) return;
    document.getElementById(`pricing-group-${naming.value}-name`)?.focus();
    naming.value = null;
  },
  { flush: 'post' },
);

function removeGroup(index: number) {
  write(withGroups(groups.value.filter((_, i) => i !== index)));
  leftNames.value = new Set(
    [...leftNames.value].flatMap((i) => (i < index ? [i] : i > index ? [i - 1] : [])),
  );
  cells.value = Object.fromEntries(
    Object.entries(cells.value).flatMap(([key, typing]) => {
      const [row, tier] = cellOf(key);
      if (row === ELSE || row < index) return [[key, typing]];
      return row === index ? [] : [[cellKey(row - 1, tier), typing]];
    }),
  );
}

function onName(index: number, name: string) {
  write(withGroups(groups.value.map((group, i) => (i === index ? { ...group, name } : group))));
}

function onNameLeft(index: number) {
  leftNames.value = new Set([...leftNames.value, index]);
  const name = groups.value[index]?.name ?? '';
  if (name !== name.trim()) onName(index, name.trim());
}

function onConditions(index: number, conditions: AnswerCondition[]) {
  write(
    withGroups(groups.value.map((group, i) => (i === index ? { ...group, conditions } : group))),
  );
}

const share = ref<Typing<number> | null>(null);
const shareText = computed(() => share.value?.text ?? String(pricing.value.halfTablePercent));
const shareInvalid = computed(
  () => share.value !== null && percentFromText(share.value.text) === undefined,
);

function onShare(text: string) {
  const before = share.value?.before ?? pricing.value.halfTablePercent;
  share.value = { text, before };
  const kept = percentFromText(text) ?? before;
  if (kept !== pricing.value.halfTablePercent) write({ ...pricing.value, halfTablePercent: kept });
}

function onShareLeft() {
  if (share.value && !shareInvalid.value) share.value = null;
}

function onCurrency(code: string) {
  write({ ...pricing.value, currency: code });
}

watch(
  () => props.setupObject.tiers.map((tier) => tier.name),
  (after, before) => {
    const next = pricingAfterTierChange(props.setupObject.pricing, before, after);
    if (next !== props.setupObject.pricing && next) write(next);

    const renamed = tierRenamed(before, after);
    const moved = (row: Row, tier: string) =>
      renamed && tier === renamed[0] && !(cellKey(row, renamed[1]) in cells.value)
        ? renamed[1]
        : tier;
    cells.value = Object.fromEntries(
      Object.entries(cells.value)
        .map(([key, typing]) => {
          const [row, tier] = cellOf(key);
          return [row, moved(row, tier), typing] as const;
        })
        .filter(([, tier]) => tiers.value.includes(tier))
        .map(([row, tier, typing]) => [cellKey(row, tier), typing]),
    );
    if (tiers.value.length === 0) share.value = null;
  },
);

const held = computed(
  () => invalidCells.value.length > 0 || shareInvalid.value || nameProblems.value.some(Boolean),
);
watch(held, (value) => emit('held', value));
onBeforeUnmount(() => {
  if (held.value) emit('held', false);
});
</script>

<template>
  <div class="pricing" data-testid="pricing">
    <p v-if="tiers.length === 0" class="pricing-note" data-testid="pricing-no-tiers">
      Prices are set by tier. Add a tier on the Tier setup card to price its tables.
    </p>
    <template v-else>
      <div class="pricing-table-block">
        <p :id="captionId" class="pricing-caption">
          A full table for one market day, in {{ pricing.currency }}
        </p>
        <ScrollBox
          class="pricing-frame"
          :class="{ 'pricing-frame--grouped': groups.length }"
          axis="x"
          testid="pricing-frame"
        >
          <table class="pricing-table" data-testid="pricing-table" :aria-describedby="captionId">
            <thead>
              <tr>
                <th scope="col" class="pricing-who">Who</th>
                <th
                  v-for="(tier, index) in tiers"
                  :id="`pricing-tier-${index}`"
                  :key="tier"
                  scope="col"
                >
                  {{ tier }}
                </th>
                <th v-if="groups.length" scope="col" class="pricing-when">In the group when</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(group, g) in groups"
                :key="g"
                class="pricing-group"
                :class="{ broken: brokenGroups[g] }"
                :data-testid="`pricing-group-${g}`"
              >
                <th scope="row" class="pricing-who" :data-testid="`pricing-group-${g}-who`">
                  <span :id="`pricing-group-${g}-label`" class="visually-hidden">{{
                    groupLabels[g]
                  }}</span>
                  <input
                    :id="`pricing-group-${g}-name`"
                    class="field pricing-name"
                    type="text"
                    autocomplete="off"
                    :value="group.name"
                    :aria-label="`Name of group ${g + 1}`"
                    :aria-invalid="shownNameProblems[g] ? true : undefined"
                    :data-testid="`pricing-group-${g}-name`"
                    @input="onName(g, ($event.target as HTMLInputElement).value)"
                    @blur="onNameLeft(g)"
                  />
                  <span
                    v-if="shownNameProblems[g]"
                    class="pricing-error pricing-name-error"
                    role="alert"
                    :data-testid="`pricing-group-${g}-name-error`"
                    >{{ shownNameProblems[g] }}</span
                  >
                  <button
                    v-if="!fixed"
                    type="button"
                    class="btn btn--secondary btn--compact pricing-remove"
                    :data-testid="`pricing-group-${g}-remove`"
                    @click="removeGroup(g)"
                  >
                    Remove group<span class="visually-hidden"> {{ groupLabels[g] }}</span>
                  </button>
                </th>
                <td v-for="(tier, index) in tiers" :key="tier">
                  <input
                    class="field pricing-cell"
                    type="text"
                    inputmode="decimal"
                    autocomplete="off"
                    :value="cellText(g, tier)"
                    :aria-labelledby="`pricing-group-${g}-label pricing-tier-${index}`"
                    :aria-invalid="isInvalid(g, tier) || undefined"
                    :data-testid="`pricing-group-${g}-price-${index}`"
                    @input="onPrice(g, tier, ($event.target as HTMLInputElement).value)"
                    @focus="onPriceFocused(g, tier, $event)"
                    @pointerdown="caret.onPointerdown"
                    @click="caret.onClick"
                    @blur="onPriceLeft(g, tier)"
                  />
                </td>
                <td class="pricing-when">
                  <ChoiceConditions
                    :questions="questions"
                    :conditions="group.conditions"
                    :fixed="fixed"
                    :testid="`pricing-group-${g}`"
                    noun="condition"
                    after="includes any of"
                    unticked="Tick the answers that meet it. Until one is ticked, this group prices nobody."
                    :owner="`in ${groupLabels[g]}`"
                    @update:conditions="(next) => onConditions(g, next)"
                  />
                  <p v-if="!group.conditions.length" class="pricing-note">
                    Until it has a condition, this group prices nobody.
                  </p>
                  <p
                    v-if="brokenGroups[g]"
                    class="pricing-error"
                    :data-testid="`pricing-group-${g}-broken`"
                  >
                    Until the condition the form no longer has is fixed, this group prices nobody,
                    and the market cannot leave draft.
                  </p>
                </td>
              </tr>
              <tr class="pricing-else">
                <th
                  id="pricing-row-everyone-else"
                  scope="row"
                  class="pricing-who"
                  data-testid="pricing-everyone-else"
                >
                  {{ EVERYONE_ELSE }}
                </th>
                <td v-for="(tier, index) in tiers" :key="tier">
                  <input
                    class="field pricing-cell"
                    type="text"
                    inputmode="decimal"
                    autocomplete="off"
                    :value="cellText(ELSE, tier)"
                    :aria-labelledby="`pricing-row-everyone-else pricing-tier-${index}`"
                    :aria-invalid="isInvalid(ELSE, tier) || undefined"
                    :data-testid="`pricing-price-${index}`"
                    @input="onPrice(ELSE, tier, ($event.target as HTMLInputElement).value)"
                    @focus="onPriceFocused(ELSE, tier, $event)"
                    @pointerdown="caret.onPointerdown"
                    @click="caret.onClick"
                    @blur="onPriceLeft(ELSE, tier)"
                  />
                </td>
                <td v-if="groups.length" class="pricing-when pricing-note">In no group</td>
              </tr>
            </tbody>
          </table>
        </ScrollBox>
      </div>
      <button
        v-if="!fixed && questions.length"
        type="button"
        class="btn btn--secondary pricing-add"
        data-testid="pricing-add-group"
        @click="addGroup"
      >
        Add a group
      </button>
      <p
        v-else-if="!fixed && !groups.length"
        class="pricing-note"
        data-testid="pricing-no-questions"
      >
        A price group reads the form's questions with answers to choose from, and this form asks
        none yet, so every vendor pays “{{ EVERYONE_ELSE }}”.
      </p>
      <p v-if="invalidCells.length" class="pricing-error" role="alert" data-testid="pricing-error">
        Enter a price like 35 or 35.50, or leave it blank for no price.
      </p>
    </template>

    <div v-if="tiers.length" class="pricing-options">
      <label class="pricing-half">
        Half table costs
        <input
          class="field pricing-percent"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          :value="shareText"
          :aria-invalid="shareInvalid || undefined"
          data-testid="pricing-half-percent"
          @input="onShare(($event.target as HTMLInputElement).value)"
          @blur="onShareLeft"
        />
        % of a full table
      </label>
      <label class="pricing-currency">
        Currency
        <select
          class="field field--select"
          :value="pricing.currency"
          data-testid="pricing-currency"
          @change="onCurrency(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="currency in CURRENCIES" :key="currency.code" :value="currency.code">
            {{ currency.code }} - {{ currency.name }}
          </option>
        </select>
      </label>
    </div>
    <p v-if="shareInvalid" class="pricing-error" role="alert" data-testid="pricing-share-error">
      The half table's share is a whole number from 0 to 100.
    </p>
    <p v-if="tiers.length" class="pricing-note">
      Optional. A tier left blank has no price, and a market with no prices shows none.
    </p>
    <p v-if="tiers.length && groups.length" class="pricing-note">
      A vendor is in a group when every one of its conditions holds of their answers. They pay the
      cheapest group they are in at their table's tier, and “{{ EVERYONE_ELSE }}” where they are in
      none or their groups leave the tier blank.
    </p>
  </div>
</template>

<style scoped>
.pricing {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  color: var(--mm-black);
}

.pricing-table {
  border-collapse: collapse;
  font-size: var(--text-sm);
}

.pricing-table-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.pricing-caption {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.pricing-table th {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  font-weight: 600;
}

.pricing-table td {
  padding: var(--space-1) var(--space-2);
}

.pricing-table :is(th, td) + :is(th, td) {
  border-left: 1px solid var(--mm-border);
}

.pricing-table thead th {
  border-bottom: 1px solid var(--mm-border);
}

.pricing-who {
  min-width: 10rem;
}

.pricing-cell {
  width: 8rem;
}

.pricing-name {
  width: 100%;
  min-width: 15rem;
}

.pricing-name-error {
  display: block;
  margin-top: var(--space-1);
  font-weight: 400;
}

.pricing-frame {
  align-self: flex-start;
  max-width: 100%;
}

.pricing-frame--grouped {
  align-self: stretch;
}

.pricing-frame--grouped .pricing-table {
  width: 100%;
}

.pricing-table :is(th, td) {
  vertical-align: top;
}

.pricing-table tbody tr + tr {
  border-top: 1px solid var(--mm-border);
}

.pricing-table tbody :is(th, td) {
  padding-top: var(--space-2);
  padding-bottom: var(--space-2);
}

.pricing-when {
  width: 100%;
}

.pricing-table .pricing-else :is(th, td) {
  vertical-align: middle;
}

.pricing-when > * + * {
  margin-top: var(--space-2);
}

.pricing-remove {
  display: block;
  margin-top: var(--space-2);
}

.pricing-add {
  align-self: flex-start;
}

.pricing-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-6);
  font-size: var(--text-sm);
}

.pricing-half,
.pricing-currency {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.pricing-percent {
  width: 4.5rem;
}

.pricing-currency .field--select {
  width: auto;
}

.field[aria-invalid='true'] {
  border-color: var(--mm-red);
}

.pricing-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.pricing-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>
