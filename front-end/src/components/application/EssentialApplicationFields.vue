<script setup lang="ts">
/**
 * The essential questions every applicant answers: their name, available dates, how many dates
 * they want, which tiers they accept, and ranked section and table type preferences. Most are
 * what the assignment solver reads, so the shape is fixed - the market plan only decides what
 * they offer. The name is the exception: it is asked whatever the plan offers, because identity
 * does not depend on it, and the solver never reads it (E13/F01/S01).
 *
 * Tier and section are asked differently on purpose. Tier is a hard filter - it sets what the
 * applicant pays for a table, and they are never placed at one they did not accept - so it is a
 * multi-select. Section is a preference they may not get, so it is a total ranking.
 *
 * One component for both applicant surfaces and the organizer's preview (`disabled`), for the
 * same no-drift reason as ApplicationFormFields: what the organizer previews must be what the
 * applicant gets. Updating a vendor's info asks the same questions (E41/F01/S02): `locked` shows
 * the answers the person may not update read-only, in the locked look the dialog's own questions
 * wear, and the `after` slot sets what the dialog says of each question under it. `disabled` alone
 * keeps the applicant's look, since the preview shows what a vendor sees.
 */
import { computed, watch } from 'vue';
import type { EssentialFormOptions } from '@/assets/types/datatypes';
import {
  AVAILABLE_DATES_LABEL,
  BUSINESS_NAME_KEY,
  BUSINESS_NAME_LABEL,
  PREFERRED_NAME_KEY,
  REQUEST_KEY,
  REQUEST_LABEL,
  PREFERRED_NAME_LABEL,
  AVAILABLE_DATES_KEY,
  FULL_NAME_KEY,
  FULL_NAME_LABEL,
  MAX_DATES_KEY,
  MAX_DATES_LABEL,
  SECTION_RANKING_KEY,
  SECTION_RANKING_LABEL,
  TABLE_TYPE_RANKING_KEY,
  TABLE_TYPE_RANKING_LABEL,
  TABLE_CHOICES,
  TABLE_CHOICE_KEY,
  TABLE_CHOICE_LABEL,
  TABLE_SHARE_EMAIL_KEY,
  TABLE_SHARE_EMAIL_LABEL,
  TIER_PREFERENCE_KEY,
  TIER_PREFERENCE_LABEL,
  formattedEssentialDate,
  isEssentialAsked,
  reconciledDatesAndTiers,
} from '@/utils/essentialFields';
import RankedChoiceInput from './RankedChoiceInput.vue';

const props = withDefaults(
  defineProps<{
    options: EssentialFormOptions;
    modelValue: Record<string, unknown>;
    errors?: Record<string, string>;
    prefix?: string;
    email?: string | null;
    disabled?: boolean;
    compact?: boolean;
    /** The questions shown read-only, by key; the tier grid is `TIER_PREFERENCE_KEY`'s. */
    locked?: readonly string[];
    /**
     * "Number of dates you want" may stay empty where the vendor's own answer holds no limit (an
     * imported row from a form that never asked), so a number an update put over it may be taken
     * away again (`validated_essential_update` takes the requiredness from `limit_required`). The
     * form always asks it.
     */
    maxDatesOptional?: boolean;
    /**
     * The table-share answer accepts the vendor's own words, as an import keeps them. Update info
     * shows those words here, so an email-only control would refuse to submit any other answer in
     * the dialog; the applicant's own form keeps its address constraint.
     */
    tableShareAcceptsWords?: boolean;
  }>(),
  {
    errors: () => ({}),
    prefix: 'apply',
    email: null,
    disabled: false,
    compact: false,
    locked: () => [],
    maxDatesOptional: false,
    tableShareAcceptsWords: false,
  },
);

defineSlots<{
  /** Under each question, named by its key; the tier grid, which answers the dates too, by the tiers'. */
  after?: (props: { question: string }) => unknown;
}>();

function isLocked(key: string): boolean {
  return props.disabled || props.locked.includes(key);
}

/**
 * Whether a question is drawn in the locked look: the `.field` primitive's one disabled state, as
 * Update info draws the market's own locked questions (T136). Only `locked` changes the look; the
 * preview's `disabled` takes the input away and keeps the applicant's white box and mint.
 */
function looksLocked(key: string): boolean {
  return props.locked.includes(key);
}

const emit = defineEmits<{
  (e: 'update:modelValue', value: Record<string, unknown>): void;
  (e: 'field-change', key: string): void;
}>();

/**
 * Tier is answered per date (E01/F05), because a tier is a hard filter and it sets the price: one
 * set for the whole application would let someone be placed at a tier they offered on one day, and
 * charged for it, on another. So this is a grid - one row per date the applicant ticked.
 */
const tiersByDate = computed(
  () => (props.modelValue[TIER_PREFERENCE_KEY] as Record<string, string[]>) ?? {},
);

function tiersOn(date: string): string[] {
  return tiersByDate.value[date] ?? [];
}

/**
 * A ranking is asked when there are two or more options AND the market has not switched it off
 * ("Ask this", E01/F06). The switch was honoured by the server and ignored here, so applicants
 * were still shown, and told they must answer, a question the organizer had turned off.
 */
const asksSectionRanking = computed(
  () => props.options.sections.length > 1 && isEssentialAsked(SECTION_RANKING_KEY, props.options),
);
/** The vendor's request, unless the organizer switched it off (E31/F04/S01). */
const asksRequest = computed(() => isEssentialAsked(REQUEST_KEY, props.options));
const request = computed(() => (props.modelValue[REQUEST_KEY] as string) ?? '');

const asksTableTypeRanking = computed(
  () =>
    props.options.tableTypes.length > 1 && isEssentialAsked(TABLE_TYPE_RANKING_KEY, props.options),
);

const sectionRanking = computed(
  () => (props.modelValue[SECTION_RANKING_KEY] as string[]) ?? props.options.sections,
);
const tableTypeRanking = computed(
  () => (props.modelValue[TABLE_TYPE_RANKING_KEY] as string[]) ?? props.options.tableTypes,
);

/**
 * A ranking is total, so it always holds every offered option - seed it from the plan's order
 * the moment the offering is known, and the applicant only ever reorders. Fewer than two options
 * is not a question, so nothing is seeded and nothing is asked.
 */
watch(
  () => props.options,
  (options) => {
    const seeded: Record<string, unknown> = {};
    if (
      asksSectionRanking.value &&
      !isLocked(SECTION_RANKING_KEY) &&
      !props.modelValue[SECTION_RANKING_KEY]
    ) {
      seeded[SECTION_RANKING_KEY] = [...options.sections];
    }
    if (
      asksTableTypeRanking.value &&
      !isLocked(TABLE_TYPE_RANKING_KEY) &&
      !props.modelValue[TABLE_TYPE_RANKING_KEY]
    ) {
      seeded[TABLE_TYPE_RANKING_KEY] = [...options.tableTypes];
    }
    if (Object.keys(seeded).length) {
      emit('update:modelValue', { ...props.modelValue, ...seeded });
    }
  },
  { immediate: true },
);

function setAnswer(key: string, value: unknown) {
  emit('update:modelValue', { ...props.modelValue, [key]: value });
  emit('field-change', key);
}

/** The choice that says "not this day", which is what makes the grid one question. */
const NOT_AVAILABLE_LABEL = 'Not available';

/**
 * Store the grid and the availability it implies, together (E19/F01/S02).
 *
 * Availability is no longer asked; it is DERIVED from the grid, through the same rule the import
 * path calls. Writing both here is what keeps the two stored answers agreeing by construction -
 * the back end refuses an available date with no tiers, and tiers for a date not available.
 */
function storeGrid(grid: Record<string, string[]>) {
  const { tiers, dates } = reconciledDatesAndTiers(grid, []);
  emit('update:modelValue', {
    ...props.modelValue,
    [TIER_PREFERENCE_KEY]: tiers,
    [AVAILABLE_DATES_KEY]: dates,
  });
  emit('field-change', TIER_PREFERENCE_KEY);
  emit('field-change', AVAILABLE_DATES_KEY);
}

function toggleTier(date: string, tier: string, checked: boolean) {
  const current = tiersOn(date);
  const next = checked ? [...current, tier] : current.filter((t) => t !== tier);
  const all = { ...tiersByDate.value };
  if (next.length) all[date] = next;
  else delete all[date];
  storeGrid(all);
}

/** Whether this applicant said they can attend that day. */
function availableOn(date: string): boolean {
  return ((props.modelValue[AVAILABLE_DATES_KEY] as string[]) ?? []).includes(date);
}

/**
 * A market with dates and no tiers has nothing to tick per day, so the day itself is the answer.
 * Stored as the grid's shape all the same, so there is still only one stored form.
 */
function setAvailable(date: string, checked: boolean) {
  const all = { ...tiersByDate.value };
  if (checked) all[date] = all[date] ?? [];
  else delete all[date];
  const dates = Object.keys(all);
  emit('update:modelValue', {
    ...props.modelValue,
    [TIER_PREFERENCE_KEY]: all,
    [AVAILABLE_DATES_KEY]: dates,
  });
  emit('field-change', AVAILABLE_DATES_KEY);
}

/** Ticking "not available" clears that day; unticking it leaves the day waiting for a tier. */
function setUnavailable(date: string, checked: boolean) {
  if (!checked) return;
  const all = { ...tiersByDate.value };
  delete all[date];
  storeGrid(all);
}

const fullName = computed(() => (props.modelValue[FULL_NAME_KEY] as string) ?? '');

const preferredName = computed(() => (props.modelValue[PREFERRED_NAME_KEY] as string) ?? '');

function onPreferredNameInput(event: Event) {
  setAnswer(PREFERRED_NAME_KEY, (event.target as HTMLInputElement).value);
}

/** As the answers hold it, an organizer's blank update included: no `businessName` trim here, or
 *  a space typed between two words would be eaten as it is typed. */
const businessNameAnswer = computed(() => {
  const given = props.modelValue[BUSINESS_NAME_KEY];
  return typeof given === 'string' ? given : '';
});

function onBusinessNameInput(event: Event) {
  setAnswer(BUSINESS_NAME_KEY, (event.target as HTMLInputElement).value);
}

function onFullNameInput(event: Event) {
  setAnswer(FULL_NAME_KEY, (event.target as HTMLInputElement).value);
}

const tableChoice = computed(() => (props.modelValue[TABLE_CHOICE_KEY] as string) ?? '');
const tableShareEmail = computed(() => (props.modelValue[TABLE_SHARE_EMAIL_KEY] as string) ?? '');

function onShareEmailInput(event: Event) {
  setAnswer(TABLE_SHARE_EMAIL_KEY, (event.target as HTMLInputElement).value);
}

function onMaxDatesInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value;
  setAnswer(MAX_DATES_KEY, raw === '' ? null : Number(raw));
}

function errorFor(key: string): string {
  return props.errors[key] || '';
}
</script>

<template>
  <div class="essential-fields" :data-testid="`${prefix}-essential-fields`">
    <div v-if="email" class="essential-email" :data-testid="`${prefix}-essential-email`">
      <span class="essential-email-label">Email</span>
      <span class="essential-email-value">{{ email }}</span>
      <span class="essential-email-note">You signed in with it; every update goes there.</span>
    </div>

    <!-- Full name. No `v-if`: unlike every other question here it is not gated on the plan
         offering anything, because who you are does not depend on the plan. -->
    <div class="essential-field" :data-testid="`${prefix}-essential-full-name`">
      <label class="essential-label" :for="`${prefix}-essential-full-name-input`">
        {{ FULL_NAME_LABEL }}
        <span class="essential-required">*</span>
      </label>
      <!-- The official name, as the builder describes it. "As you would like it read out" was the
           preferred name's job, asked just below (E26 re-walk). -->
      <p class="essential-help" :data-testid="`${prefix}-essential-full-name-help`">
        Your full name, as it appears officially. One field: write it however you write it.
      </p>
      <input
        :id="`${prefix}-essential-full-name-input`"
        class="field essential-text-input"
        :class="{ 'field--compact': compact, error: errorFor(FULL_NAME_KEY) }"
        type="text"
        autocomplete="name"
        :value="fullName"
        :disabled="isLocked(FULL_NAME_KEY)"
        :data-testid="`${prefix}-essential-full-name-input`"
        @input="onFullNameInput"
      />
      <p
        v-if="errorFor(FULL_NAME_KEY)"
        class="essential-error"
        :data-testid="`${prefix}-essential-error-full-name`"
      >
        {{ errorFor(FULL_NAME_KEY) }}
      </p>
      <slot name="after" :question="FULL_NAME_KEY" />
    </div>

    <!-- Preferred name. Optional, and asked of everyone: identity does not depend on the plan
         (E19/F02/S01). The legal name stays stored and stays on the review card. -->
    <div class="essential-field" :data-testid="`${prefix}-essential-preferred-name`">
      <label class="essential-label" :for="`${prefix}-essential-preferred-name-input`">
        {{ PREFERRED_NAME_LABEL }}
      </label>
      <p class="essential-help">
        What you would like to be called, if it is not the name above. This is the name that appears
        on lists and beside your table.
      </p>
      <input
        :id="`${prefix}-essential-preferred-name-input`"
        class="field essential-text-input"
        :class="{ 'field--compact': compact }"
        type="text"
        autocomplete="nickname"
        :value="preferredName"
        :disabled="isLocked(PREFERRED_NAME_KEY)"
        :data-testid="`${prefix}-essential-preferred-name-input`"
        @input="onPreferredNameInput"
      />
      <slot name="after" :question="PREFERRED_NAME_KEY" />
    </div>

    <!-- Business name. Optional, and asked of every form with no switch (T502): the name on some
         vendors' name tags, shown under their name at the door and never in its place. -->
    <div class="essential-field" :data-testid="`${prefix}-essential-business-name`">
      <label class="essential-label" :for="`${prefix}-essential-business-name-input`">
        {{ BUSINESS_NAME_LABEL }}
      </label>
      <p class="essential-help">
        The name of your business or stall, if you trade under one. Leave it empty if you do not.
      </p>
      <input
        :id="`${prefix}-essential-business-name-input`"
        class="field essential-text-input"
        :class="{ 'field--compact': compact }"
        type="text"
        autocomplete="organization"
        :value="businessNameAnswer"
        :disabled="isLocked(BUSINESS_NAME_KEY)"
        :data-testid="`${prefix}-essential-business-name-input`"
        @input="onBusinessNameInput"
      />
      <slot name="after" :question="BUSINESS_NAME_KEY" />
    </div>

    <!-- Max dates -->
    <div
      v-if="options.dates.length"
      class="essential-field"
      :data-testid="`${prefix}-essential-max-dates`"
    >
      <label class="essential-label" :for="`${prefix}-essential-max-dates-input`">
        {{ MAX_DATES_LABEL }}
        <span v-if="!maxDatesOptional" class="essential-required">*</span>
      </label>
      <!-- The days are answered below, in the tier grid's "Not available": this pointed "above",
           at a question the form no longer asks on its own. -->
      <p class="essential-help">
        Being free on a day doesn't commit you to it: you'll be given at most this many of the days
        you can come.
      </p>
      <input
        :id="`${prefix}-essential-max-dates-input`"
        class="field essential-max-input"
        :class="{ 'field--compact': compact, error: errorFor(MAX_DATES_KEY) }"
        type="number"
        min="1"
        :max="options.dates.length"
        inputmode="numeric"
        :value="(modelValue[MAX_DATES_KEY] as number | null) ?? ''"
        :disabled="isLocked(MAX_DATES_KEY)"
        :data-testid="`${prefix}-essential-max-dates-input`"
        @input="onMaxDatesInput"
      />
      <p
        v-if="errorFor(MAX_DATES_KEY)"
        class="essential-error"
        :data-testid="`${prefix}-essential-error-max-dates`"
      >
        {{ errorFor(MAX_DATES_KEY) }}
      </p>
      <slot name="after" :question="MAX_DATES_KEY" />
    </div>

    <!-- Tier preference: a hard filter, so a multi-select rather than a ranking -->
    <div
      v-if="options.dates.length"
      class="essential-field"
      :data-testid="`${prefix}-essential-tier-preference`"
    >
      <span class="essential-label">
        {{ options.tiers.length ? TIER_PREFERENCE_LABEL : AVAILABLE_DATES_LABEL }}
        <span class="essential-required">*</span>
      </span>
      <p v-if="options.tiers.length" class="essential-help">
        For each day, tick every tier you would be considered for. Tick
        <strong>{{ NOT_AVAILABLE_LABEL }}</strong> for a day you cannot attend. You will never be
        placed in a tier you leave unticked, even if it means going unplaced.
      </p>
      <!-- A market with dates but no tiers still asks about the DAYS: `asked_essential_keys` gates
           availability on dates and tier preference on tiers, so the grid follows the dates and
           the tier column simply is not there. Merging the two questions must not make one of them
           vanish with the other's offering. -->
      <p v-else class="essential-help">Tick every market day you could attend.</p>
      <!--
        ONE question, not two (E19/F01/S02).

        It used to ask availability first and then tiers per ticked date. An organizer's own form
        has always asked it as a single grid - for each day, every tier the applicant would take, or
        None on a day they cannot come - so availability is implicit in the tier answer.
        Asking twice made an applicant discover an order, and made two answers that could disagree.

        The stored shape has not changed: availability is DERIVED here through the same rule the
        importer calls, so the solver, the review card and the dashboard all still read one shape.
      -->
      <div
        v-for="date in options.dates"
        :key="date"
        class="essential-tier-day"
        :data-testid="`${prefix}-essential-tier-day-${date}`"
      >
        <span
          class="essential-tier-day-label"
          :data-testid="`${prefix}-essential-tier-day-label`"
          >{{ formattedEssentialDate(date) }}</span
        >
        <div
          class="essential-choice-list"
          :class="{
            error: errorFor(TIER_PREFERENCE_KEY),
            locked: looksLocked(TIER_PREFERENCE_KEY),
          }"
        >
          <label
            v-for="tier in options.tiers"
            :key="tier"
            class="essential-choice"
            :class="{
              checked: tiersOn(date).includes(tier),
              locked: looksLocked(TIER_PREFERENCE_KEY),
            }"
          >
            <input
              type="checkbox"
              :checked="tiersOn(date).includes(tier)"
              :disabled="isLocked(TIER_PREFERENCE_KEY)"
              :data-testid="`${prefix}-essential-tier-${date}-${tier}`"
              @change="toggleTier(date, tier, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ tier }}</span>
          </label>

          <!-- With tiers, "not available" is what makes the grid one question. Without them there
               is nothing to tick per day, so the day itself is the answer. -->
          <label
            v-if="options.tiers.length"
            class="essential-choice essential-choice--unavailable"
            :class="{
              checked: !tiersOn(date).length,
              locked: looksLocked(TIER_PREFERENCE_KEY),
            }"
          >
            <input
              type="checkbox"
              :checked="!tiersOn(date).length"
              :disabled="isLocked(TIER_PREFERENCE_KEY)"
              :data-testid="`${prefix}-essential-unavailable-${date}`"
              @change="setUnavailable(date, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ NOT_AVAILABLE_LABEL }}</span>
          </label>
          <label
            v-else
            class="essential-choice"
            :class="{ checked: availableOn(date), locked: looksLocked(TIER_PREFERENCE_KEY) }"
          >
            <input
              type="checkbox"
              :checked="availableOn(date)"
              :disabled="isLocked(TIER_PREFERENCE_KEY)"
              :data-testid="`${prefix}-essential-date-${date}`"
              @change="setAvailable(date, ($event.target as HTMLInputElement).checked)"
            />
            <span>I can attend</span>
          </label>
        </div>
      </div>
      <p
        v-if="errorFor(TIER_PREFERENCE_KEY)"
        class="essential-error"
        :data-testid="`${prefix}-essential-error-tier-preference`"
      >
        {{ errorFor(TIER_PREFERENCE_KEY) }}
      </p>
      <slot name="after" :question="TIER_PREFERENCE_KEY" />
    </div>

    <!-- Table choice: fixed options, not plan-derived -->
    <div
      v-if="options.dates.length"
      class="essential-field"
      :data-testid="`${prefix}-essential-table-choice`"
    >
      <span class="essential-label">
        {{ TABLE_CHOICE_LABEL }}
        <span class="essential-required">*</span>
      </span>
      <p class="essential-help">
        A table seats two vendors side by side. Say whether you want one to yourself.
      </p>
      <div
        class="essential-choice-list"
        :class="{ error: errorFor(TABLE_CHOICE_KEY), locked: looksLocked(TABLE_CHOICE_KEY) }"
      >
        <label
          v-for="choice in TABLE_CHOICES"
          :key="choice.value"
          class="essential-choice"
          :class="{
            checked: tableChoice === choice.value,
            locked: looksLocked(TABLE_CHOICE_KEY),
          }"
        >
          <input
            type="radio"
            :name="`${prefix}-table-choice`"
            :value="choice.value"
            :checked="tableChoice === choice.value"
            :disabled="isLocked(TABLE_CHOICE_KEY)"
            :data-testid="`${prefix}-essential-table-choice-${choice.value}`"
            @change="setAnswer(TABLE_CHOICE_KEY, choice.value)"
          />
          <span>{{ choice.label }}</span>
        </label>
      </div>
      <p
        v-if="errorFor(TABLE_CHOICE_KEY)"
        class="essential-error"
        :data-testid="`${prefix}-essential-error-table-choice`"
      >
        {{ errorFor(TABLE_CHOICE_KEY) }}
      </p>
      <slot name="after" :question="TABLE_CHOICE_KEY" />
    </div>

    <!-- Table-share partner: optional, and usually blank -->
    <div
      v-if="options.dates.length"
      class="essential-field"
      :data-testid="`${prefix}-essential-table-share-email`"
    >
      <label class="essential-label" :for="`${prefix}-essential-table-share-email-input`">
        {{ TABLE_SHARE_EMAIL_LABEL }}
      </label>
      <p class="essential-help">
        Optional. If someone specific is sharing with you, put their email here and we'll try to
        seat you together. Leave it blank and you may be paired with another vendor.
      </p>
      <input
        :id="`${prefix}-essential-table-share-email-input`"
        class="field essential-text-input"
        :class="{ 'field--compact': compact }"
        :type="tableShareAcceptsWords ? 'text' : 'email'"
        autocomplete="off"
        placeholder="their@example.com"
        :value="tableShareEmail"
        :disabled="isLocked(TABLE_SHARE_EMAIL_KEY)"
        :data-testid="`${prefix}-essential-table-share-email-input`"
        @input="onShareEmailInput"
      />
      <slot name="after" :question="TABLE_SHARE_EMAIL_KEY" />
    </div>

    <!-- Section preference -->
    <div
      v-if="asksSectionRanking"
      class="essential-field"
      :data-testid="`${prefix}-essential-section-ranking`"
    >
      <span class="essential-label">
        {{ SECTION_RANKING_LABEL }}
        <span class="essential-required">*</span>
      </span>
      <!-- A locked ranking draws no arrows, so it says nothing of them. The preview's `disabled`
           keeps the line: it is what a vendor reads. -->
      <p v-if="!looksLocked(SECTION_RANKING_KEY)" class="essential-help">
        Use the arrows to order the sections, first choice on top.
      </p>
      <RankedChoiceInput
        :modelValue="sectionRanking"
        :testid="`${prefix}-essential-section-rank`"
        :disabled="isLocked(SECTION_RANKING_KEY)"
        :locked="looksLocked(SECTION_RANKING_KEY)"
        @update:modelValue="(v: string[]) => setAnswer(SECTION_RANKING_KEY, v)"
      />
      <slot name="after" :question="SECTION_RANKING_KEY" />
    </div>

    <!-- Table type preference -->
    <div
      v-if="asksTableTypeRanking"
      class="essential-field"
      :data-testid="`${prefix}-essential-table-type-ranking`"
    >
      <span class="essential-label">
        {{ TABLE_TYPE_RANKING_LABEL }}
        <span class="essential-required">*</span>
      </span>
      <p v-if="!looksLocked(TABLE_TYPE_RANKING_KEY)" class="essential-help">
        Use the arrows to order the table types, first choice on top.
      </p>
      <RankedChoiceInput
        :modelValue="tableTypeRanking"
        :testid="`${prefix}-essential-table-type-rank`"
        :disabled="isLocked(TABLE_TYPE_RANKING_KEY)"
        :locked="looksLocked(TABLE_TYPE_RANKING_KEY)"
        @update:modelValue="(v: string[]) => setAnswer(TABLE_TYPE_RANKING_KEY, v)"
      />
      <slot name="after" :question="TABLE_TYPE_RANKING_KEY" />
    </div>

    <!-- What else they need, in their own words (E31/F04/S01). Optional, and last: it is about the
         day, not about which table. -->
    <div v-if="asksRequest" class="essential-field" :data-testid="`${prefix}-essential-request`">
      <label class="essential-label" :for="`${prefix}-essential-request-input`">
        {{ REQUEST_LABEL }}
      </label>
      <p class="essential-help">
        An extra chair, an outlet, a spot near the door - anything the organizers should know.
      </p>
      <textarea
        :id="`${prefix}-essential-request-input`"
        class="field field--textarea essential-request-input"
        rows="3"
        :value="request"
        :disabled="isLocked(REQUEST_KEY)"
        :data-testid="`${prefix}-essential-request-input`"
        @input="setAnswer(REQUEST_KEY, ($event.target as HTMLTextAreaElement).value)"
      />
      <slot name="after" :question="REQUEST_KEY" />
    </div>
  </div>
</template>

<style scoped>
.essential-fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.essential-email {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
}

.essential-email-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.essential-email-value {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

/*
 * On beige, not on white. `--mm-text-muted` is 4.63 on white and 4.23 on `--mm-beige`, so this note
 * was the one place the palette's "only --mm-black is ever set on beige" assumption was untrue.
 */
.essential-email-note {
  font-size: var(--text-xs);
  color: var(--mm-black);
  opacity: 0.75;
}

.essential-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.essential-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.essential-required {
  color: var(--mm-red);
}

.essential-help {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin: 0;
}

.essential-choice-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  padding: var(--space-1);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.essential-choice-list.error {
  border-color: var(--mm-red);
}

.essential-choice {
  display: flex;
  flex-direction: row;
  align-items: center;
  min-height: var(--target-min);
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.essential-choice:hover {
  background: var(--mm-beige);
}

.essential-choice.checked {
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
  border-color: color-mix(in srgb, var(--mm-green) 16%, transparent);
}

.essential-choice input[type='checkbox'],
.essential-choice input[type='radio'] {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  cursor: pointer;
}

/*
 * A locked answer (Update info) reads as the `.field` primitive's one disabled state, as the
 * dialog's own locked questions do (`ApplicationFormFields.vue`): beige, muted, not taken. The
 * chosen row keeps its line and its tick, without the applicant's mint, which says "your choice,
 * change it".
 */
.essential-choice-list.locked {
  background: var(--mm-beige);
}

.essential-choice.locked,
.essential-choice.locked input[type='checkbox'],
.essential-choice.locked input[type='radio'] {
  color: var(--mm-text-muted-on-beige);
  cursor: not-allowed;
}

.essential-choice.locked:hover {
  background: none;
}

.essential-choice.locked.checked {
  background: none;
  border-color: var(--mm-border);
}

/* The fields are the `.field` primitive, which owns their box and their one disabled state. */
.essential-text-input.error {
  border-color: var(--mm-red);
}

/* A few lines of the vendor's own words: as tall as they need, resized by them. */
.essential-request-input {
  line-height: 1.4;
}

.essential-max-input {
  width: 120px;
}

.essential-max-input.error {
  border-color: var(--mm-red);
}

.essential-error {
  font-size: var(--text-xs);
  color: var(--mm-red);
  margin: var(--space-hairline) 0 0;
}
.essential-tier-day {
  margin-bottom: var(--space-2);
}

.essential-tier-day-label {
  display: block;
  font-size: var(--text-xs);
  margin-bottom: var(--space-1);
  color: var(--mm-black);
}
</style>
