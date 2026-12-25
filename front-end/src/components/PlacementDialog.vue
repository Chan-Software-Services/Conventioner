<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import { vendorLabel, vendorOption } from '@/utils/personChoice';
import { type VendorNames } from '@/utils/vendorIdentity';
import { vendorFound, type VendorSearch } from '@/utils/resultFilters';
import type { DialogSubmission } from '@/utils/useDialogSubmit';
import {
  FULL_TABLE,
  HALF_TABLE_LEFT,
  HALF_TABLE_RIGHT,
  groupCandidates,
  placementWarnings,
  seatAMoveKeeps,
  seatLabel,
  tableInWords,
  seatWarnings,
  type EmptySeat,
  type PlaceableVendor,
  type Seat,
  type SeatedVendor,
} from '@/utils/placementChange';

const props = defineProps<{
  open: boolean;
  mode: 'place' | 'occupied';
  date: string;
  dateLabel: string;
  tableCode: string;
  section: string;
  tier: string;
  seat: Seat | null;
  occupantEmail?: string | null;
  vendors: PlaceableVendor[];
  datesHeld: Record<string, string[]>;
  marketCeiling: number | null;
  seated: SeatedVendor[];
  emptySeats: EmptySeat[];
  vendorNames: VendorNames;
  vendorSearch: VendorSearch;
  submission: DialogSubmission;
  deduction?: { amount: string; name: string } | null;
  resultsOut?: boolean;
  question?: { sentence: string; change: 'free' | 'move' | 'swap' } | null;
}>();

const emit = defineEmits<{
  place: [payload: { email: string; seat: Seat }];
  free: [deductOwed: boolean];
  swap: [email: string];
  move: [payload: { tableCode: string; seat: Seat }];
  view: [];
  anyway: [];
  close: [];
}>();

const sending = computed(() => props.submission.sending.value);

const chosenEmail = ref('');
const deductOwed = ref(false);
const chosenSeat = ref<Seat>(FULL_TABLE);
const swapWith = ref('');
const action = ref<'move' | 'swap'>('move');
const moveTo = ref('');
const moveSeat = ref<Seat>(FULL_TABLE);

watch(
  () => [props.open, props.tableCode, props.seat] as const,
  () => {
    chosenEmail.value = '';
    swapWith.value = '';
    moveTo.value = '';
    deductOwed.value = false;
    chosenSeat.value = props.seat ?? FULL_TABLE;
    action.value = props.emptySeats.length ? 'move' : 'swap';
  },
  { immediate: true },
);

watch(action, () => {
  moveTo.value = '';
  swapWith.value = '';
});

const seatChoices: Seat[] = [FULL_TABLE, HALF_TABLE_LEFT, HALF_TABLE_RIGHT];
const seatIsFixed = computed(() => props.seat !== null);

function datesHeldBy(email: string): string[] {
  return props.datesHeld[email.toLowerCase()] ?? [];
}

function vendorFor(email: string | null | undefined): PlaceableVendor | undefined {
  const address = String(email ?? '').toLowerCase();
  return props.vendors.find((vendor) => vendor.email.toLowerCase() === address);
}

const candidates = computed(() =>
  props.vendors.filter((vendor) => !datesHeldBy(vendor.email).includes(props.date)),
);
const groups = computed(() =>
  groupCandidates(
    candidates.value,
    { date: props.date, tier: props.tier, seat: props.seat, marketCeiling: props.marketCeiling },
    datesHeldBy,
  ),
);

const seatedElsewhere = computed(() =>
  props.seated.filter((vendor) => vendor.tableCode !== props.tableCode),
);
const seatedElsewhereOf = computed(
  () => new Map(seatedElsewhere.value.map((vendor) => [vendor.email, vendor])),
);
const mover = computed(() => seatedElsewhereOf.value.get(chosenEmail.value));
watch(mover, (moving, wasMoving) => {
  if (moving) chosenSeat.value = seatAMoveKeeps(moving.seat, props.seat);
  else if (wasMoving) chosenSeat.value = props.seat ?? FULL_TABLE;
});

const warnings = computed(() =>
  mover.value
    ? seatWarnings(vendorFor(chosenEmail.value), props.date, props.tier, chosenSeat.value)
    : placementWarnings(vendorFor(chosenEmail.value), {
        date: props.date,
        tier: props.tier,
        seat: chosenSeat.value,
        datesHeld: datesHeldBy(chosenEmail.value),
        marketCeiling: props.marketCeiling,
      }),
);

const swapWarnings = computed(() => {
  const target = swapPartners.value.find((t) => t.email === swapWith.value);
  if (!target || !props.occupantEmail || !props.seat) return [];
  return [
    {
      email: props.occupantEmail,
      warnings: seatWarnings(vendorFor(props.occupantEmail), props.date, target.tier, target.seat),
    },
    {
      email: target.email,
      warnings: seatWarnings(vendorFor(target.email), props.date, props.tier, props.seat),
    },
  ].filter((side) => side.warnings.length > 0);
});
const canPlace = computed(() => Boolean(chosenEmail.value) && !sending.value);
const canSwap = computed(() => Boolean(swapWith.value) && !sending.value);

const moveTarget = computed(() => props.emptySeats.find((seat) => seat.tableCode === moveTo.value));
watch(
  () => props.emptySeats,
  (seats) => {
    if (moveTo.value && !seats.some((seat) => seat.tableCode === moveTo.value)) moveTo.value = '';
  },
);
watch(moveTarget, (target) => {
  if (target) moveSeat.value = seatAMoveKeeps(props.seat ?? FULL_TABLE, target.seat);
});
const moveWarnings = computed(() => {
  const target = moveTarget.value;
  if (!target) return [];
  return seatWarnings(vendorFor(props.occupantEmail), props.date, target.tier, moveSeat.value);
});
const canMove = computed(() => Boolean(moveTarget.value) && !sending.value);

const occupiedPrimary = computed(() =>
  action.value === 'move'
    ? { label: 'Move them', testid: 'placement-dialog-move', enabled: canMove.value }
    : { label: 'Swap seats', testid: 'placement-dialog-swap', enabled: canSwap.value },
);
const placeLabel = computed(() => (mover.value ? 'Move them here' : 'Assign them here'));
const primaryLabel = computed(() =>
  props.mode === 'place' ? placeLabel.value : occupiedPrimary.value.label,
);
const primaryEnabled = computed(() =>
  props.mode === 'place' ? canPlace.value : occupiedPrimary.value.enabled,
);

const ANYWAY_LABELS = { free: 'Free anyway', move: 'Move anyway', swap: 'Swap anyway' } as const;
const anywayLabel = computed(() => (props.question ? ANYWAY_LABELS[props.question.change] : ''));

function submitPrimary() {
  if (props.question) return;
  if (props.mode === 'place') {
    if (!canPlace.value) return;
    emit('place', { email: chosenEmail.value, seat: chosenSeat.value });
    return;
  }
  if (action.value === 'move') {
    const target = moveTarget.value;
    if (!canMove.value || !target) return;
    emit('move', { tableCode: target.tableCode, seat: moveSeat.value });
    return;
  }
  if (!canSwap.value) return;
  emit('swap', swapWith.value);
}

const label = (email: string | null | undefined): string => vendorLabel(email, props.vendorNames);

const resultsOutNote = computed(() => {
  if (!props.resultsOut) return '';
  if (props.mode === 'place') {
    return (
      'Results are published, so whoever you assign here reads this table on their vendor page ' +
      'at once, and nothing is sent to them.'
    );
  }
  const seat = tableInWords(props.tableCode, props.seat ?? FULL_TABLE);
  return (
    `Results are published, so the vendor page of ${label(props.occupantEmail)} tells them they ` +
    `have ${seat} on ${props.dateLabel}. Freeing, moving or swapping them changes what it says, ` +
    'and nothing is sent to them.'
  );
});

function whereTheySit(target: SeatedVendor): string {
  if (target.seat === FULL_TABLE) return target.tableCode;
  return tableInWords(target.tableCode, target.seat);
}

const vendorChoice = (email: string): PickerOption => vendorOption(email, props.vendorNames);

const placeGroups = computed((): PickerGroup[] => [
  {
    label: 'Fits this seat',
    testid: 'placement-dialog-fits',
    options: groups.value.fits.map((v) => vendorChoice(v.email)),
  },
  {
    label: 'Would override their answers',
    testid: 'placement-dialog-overrides',
    options: groups.value.overrides.map((v) => vendorChoice(v.email)),
  },
  {
    label: 'Not approved',
    testid: 'placement-dialog-not-approved',
    options: groups.value.notApproved.map((v) => vendorChoice(v.email)),
  },
  {
    label: 'Added by hand',
    testid: 'placement-dialog-added',
    options: groups.value.addedByHand.map((v) => vendorChoice(v.email)),
  },
  {
    label: 'Seated elsewhere today (moves them)',
    testid: 'placement-dialog-seated-elsewhere',
    options: seatedElsewhere.value.map((vendor) => ({
      ...vendorChoice(vendor.email),
      detail: `Leaves ${tableInWords(vendor.tableCode, vendor.seat)}`,
    })),
  },
]);
function findsToPlace(option: PickerOption, words: string): boolean {
  const vendor = seatedElsewhereOf.value.get(option.value);
  const where = vendor ? [vendor.tableCode, vendor.section] : [];
  return vendorFound(words, option.value, props.vendorSearch, where);
}

const swapPartners = computed(() => {
  const occupant = String(props.occupantEmail ?? '').toLowerCase();
  return props.seated.filter((target) => target.email.toLowerCase() !== occupant);
});
const swapGroups = computed((): PickerGroup[] => [
  {
    options: swapPartners.value.map((target) => ({
      ...vendorChoice(target.email),
      detail: whereTheySit(target),
    })),
  },
]);
const swapTargetOf = computed(
  () => new Map(swapPartners.value.map((target) => [target.email, target])),
);
function findsToSwap(option: PickerOption, words: string): boolean {
  const target = swapTargetOf.value.get(option.value);
  const where = target ? [target.tableCode, target.section] : [];
  return vendorFound(words, option.value, props.vendorSearch, where);
}

const moveGroups = computed((): PickerGroup[] => {
  const groups: PickerGroup[] = [];
  let last = '';
  for (const seat of props.emptySeats) {
    if (!groups.length || seat.section !== last) {
      last = seat.section;
      groups.push({ label: [seat.section, seat.tier].filter(Boolean).join(', '), options: [] });
    }
    groups.at(-1)!.options.push({
      value: seat.tableCode,
      label: seat.tableCode,
      detail: seatLabel(seat.seat ?? FULL_TABLE),
    });
  }
  return groups;
});
const emptySeatOf = computed(() => new Map(props.emptySeats.map((seat) => [seat.tableCode, seat])));
function findsToMove(option: PickerOption, words: string): boolean {
  const seat = emptySeatOf.value.get(option.value);
  const needle = words.trim().toLowerCase();
  const where = seat ? [seat.tableCode, seat.section, seat.location, seat.tier] : [];
  return where.some((text) => (text ?? '').toLowerCase().includes(needle));
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="tableCode"
    testid="placement-dialog"
    size="wide"
    scroll="body"
    :confirm-label="question ? anywayLabel : primaryLabel"
    :confirm-disabled="!question && !primaryEnabled"
    :submission="submission"
    @close="emit('close')"
    @submit="submitPrimary"
  >
    <p class="placement-dialog-sub">
      {{ dateLabel }}<span v-if="section"> - {{ section }}</span
      ><span v-if="tier">, {{ tier }}</span>
    </p>

    <p v-if="question" class="placement-question" data-testid="placement-dialog-here">
      <EmailAddress :words="question.sentence" />
    </p>

    <template v-else-if="mode === 'place'">
      <SearchPicker
        v-model="chosenEmail"
        :groups="placeGroups"
        :finds="findsToPlace"
        label="Who sits here"
        placeholder="Search by name, business or email…"
        testid="placement-dialog-vendor"
      />
      <p v-if="candidates.length === 0" class="placement-note">
        Every vendor who applied already has a table on this date.<template
          v-if="seatedElsewhere.length"
        >
          Choosing one moves them here.</template
        >
      </p>

      <fieldset v-if="!seatIsFixed" class="placement-field">
        <legend class="field-label">Which seat</legend>
        <label v-for="option in seatChoices" :key="option" class="placement-radio">
          <input
            v-model="chosenSeat"
            type="radio"
            :value="option"
            :data-testid="`placement-dialog-seat-${option}`"
          />
          <span>{{ seatLabel(option) }}</span>
        </label>
      </fieldset>
      <p v-else class="placement-note" data-testid="placement-dialog-fixed-seat">
        {{ seatLabel(chosenSeat) }} - the other side is taken.
      </p>

      <ul v-if="warnings.length" class="placement-warnings" data-testid="placement-dialog-warning">
        <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
      </ul>
    </template>

    <template v-else>
      <div class="placement-occupant-row">
        <p class="placement-occupant">
          <strong data-testid="placement-dialog-occupant"
            ><EmailAddress :words="label(occupantEmail)"
          /></strong>
          holds this seat.
        </p>
        <button
          type="button"
          class="btn btn--secondary btn--compact"
          :disabled="sending"
          data-testid="placement-dialog-view-vendor"
          @click="emit('view')"
        >
          View vendor
        </button>
      </div>

      <fieldset class="placement-field">
        <legend class="field-label">What to do with them</legend>
        <label class="placement-radio">
          <input
            v-model="action"
            type="radio"
            value="move"
            data-testid="placement-dialog-action-move"
          />
          <span>Move to an empty seat</span>
        </label>
        <label class="placement-radio">
          <input
            v-model="action"
            type="radio"
            value="swap"
            data-testid="placement-dialog-action-swap"
          />
          <span>Swap with someone seated</span>
        </label>
      </fieldset>

      <template v-if="action === 'move'">
        <SearchPicker
          v-model="moveTo"
          :groups="moveGroups"
          :finds="findsToMove"
          label="Move them to"
          placeholder="Search by table, section or tier…"
          none-word="Nothing"
          testid="placement-dialog-move-target"
        />
        <p v-if="emptySeats.length === 0" class="placement-note">
          Every table is taken on this date, so there is nowhere empty to move them.
        </p>

        <template v-if="moveTarget">
          <fieldset v-if="!moveTarget.seat" class="placement-field">
            <legend class="field-label">Which seat</legend>
            <label v-for="option in seatChoices" :key="option" class="placement-radio">
              <input
                v-model="moveSeat"
                type="radio"
                :value="option"
                :data-testid="`placement-dialog-seat-${option}`"
              />
              <span>{{ seatLabel(option) }}</span>
            </label>
          </fieldset>
          <p v-else class="placement-note" data-testid="placement-dialog-fixed-seat">
            {{ seatLabel(moveSeat) }} - the other side is taken.
          </p>

          <ul
            v-if="moveWarnings.length"
            class="placement-warnings"
            data-testid="placement-dialog-move-warning"
          >
            <li v-for="warning in moveWarnings" :key="warning">{{ warning }}</li>
          </ul>
        </template>
      </template>

      <template v-else>
        <SearchPicker
          v-model="swapWith"
          :groups="swapGroups"
          :finds="findsToSwap"
          label="Swap them with"
          placeholder="Search by name, business, email or table…"
          testid="placement-dialog-swap-target"
        />
        <p v-if="swapPartners.length === 0" class="placement-note">
          Nobody else holds a table on this date, so there is nobody to trade with.
        </p>
      </template>

      <div
        v-if="action === 'swap' && swapWarnings.length"
        class="placement-swap-warnings"
        data-testid="placement-dialog-swap-warning"
      >
        <div v-for="side in swapWarnings" :key="side.email" :data-vendor-email="side.email">
          <p class="placement-swap-name"><EmailAddress :words="label(side.email)" /></p>
          <ul class="placement-warnings">
            <li v-for="warning in side.warnings" :key="warning">{{ warning }}</li>
          </ul>
        </div>
      </div>

      <p class="placement-note">
        Freeing this seat leaves them with no table on this date until they are assigned again.
      </p>
      <label v-if="deduction" class="placement-radio placement-deduct">
        <input v-model="deductOwed" type="checkbox" data-testid="placement-dialog-deduct" />
        <span
          >Also remove its {{ deduction.amount }} from what
          <EmailAddress :words="deduction.name" /> owes? (Cancelled before the deadline: a refund
          may be due.)</span
        >
      </label>
    </template>

    <p
      v-if="resultsOutNote"
      class="placement-results-out"
      data-testid="placement-dialog-results-out"
    >
      <EmailAddress :words="resultsOutNote" />
    </p>

    <template #actions>
      <button
        type="button"
        class="btn btn--secondary"
        :disabled="sending"
        data-testid="placement-dialog-cancel"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        v-if="question"
        type="button"
        :class="['btn', question.change === 'free' ? 'btn--destructive' : 'btn--primary']"
        :disabled="sending"
        data-testid="placement-dialog-anyway"
        @click="emit('anyway')"
      >
        {{ anywayLabel }}
      </button>
      <button
        v-else-if="mode === 'occupied'"
        type="button"
        class="btn btn--destructive"
        :disabled="sending"
        data-testid="placement-dialog-free"
        @click="emit('free', !!deduction && deductOwed)"
      >
        Free this seat
      </button>
      <button
        v-if="!question && mode === 'place'"
        type="submit"
        class="btn btn--primary"
        :disabled="!canPlace"
        data-testid="placement-dialog-confirm"
      >
        {{ placeLabel }}
      </button>
      <button
        v-else-if="!question"
        type="submit"
        class="btn btn--primary"
        :disabled="!occupiedPrimary.enabled"
        :data-testid="occupiedPrimary.testid"
      >
        {{ occupiedPrimary.label }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.placement-dialog-sub {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.placement-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border: none;
  padding: 0;
  margin: 0;
}

.placement-field legend {
  padding: 0;
}

.placement-radio {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

@media (width <= 640px) {
  .placement-radio {
    min-height: var(--target-min);
  }
}

.placement-deduct {
  align-items: flex-start;
}

.placement-deduct input {
  margin-top: var(--space-hairline);
}

.placement-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.placement-question {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-black);
}

.placement-results-out {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-yellow-on-tint);
}

.placement-occupant-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-3);
}

.placement-occupant {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.placement-warnings {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-xs);
  color: var(--mm-text-yellow-on-tint);
}

.placement-swap-warnings {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.placement-swap-name {
  margin: 0 0 var(--space-1);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-black);
}

.placement-occupant strong :deep(*),
.placement-swap-name :deep(*) {
  font-weight: 600;
}
</style>
