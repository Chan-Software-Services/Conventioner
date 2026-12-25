<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import IconCheck from '@/components/icons/IconCheck.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ScrollBox from '@/components/ScrollBox.vue';

export interface PickerOption {
  value: string;
  label: string;
  detail?: string;
  chip?: string;
  address?: boolean;
  disabled?: boolean;
}

export interface PickerGroup {
  label?: string;
  testid?: string;
  options: PickerOption[];
}

const props = defineProps<
  {
    groups: PickerGroup[];
    finds: (option: PickerOption, words: string) => boolean;
    label: string;
    placeholder?: string;
    testid: string;
    cap?: number;
    acceptsTyped?: boolean;
    noneWord?: string;
    holdsChoice?: boolean;
    disabled?: boolean;
    describedBy?: string;
    listOver?: boolean;
    wordsAreValue?: boolean;
    hideLabel?: boolean;
    compact?: boolean;
    invalid?: boolean;
    clearsOnChoice?: boolean;
    fieldId?: string;
    hidesEmptiedGroups?: boolean;
    leads?: PickerOption[];
  } & ({ multiple?: false; modelValue: string } | { multiple: true; modelValue: string[] })
>();

const emit = defineEmits<{ 'update:modelValue': [value: string | string[]] }>();

const id = useId();
const inputId = computed(() => props.fieldId ?? `${id}-input`);
const listId = `${id}-list`;
const optionId = (index: number) => `${id}-option-${index}`;
const moreId = `${id}-more`;

const leads = computed(() => props.leads ?? []);
const allOptions = computed(() => [
  ...leads.value,
  ...props.groups.flatMap((group) => group.options),
]);
const hasChoices = computed(() => allOptions.value.length > 0);
const chosenOption = computed(() =>
  props.multiple ? undefined : allOptions.value.find((option) => option.value === props.modelValue),
);
const keptWords = computed(() =>
  props.acceptsTyped && !props.multiple && !chosenOption.value ? props.modelValue : '',
);
const chosenValues = computed(() => (props.multiple ? props.modelValue : []));
const isChosen = (option: PickerOption) =>
  props.multiple ? props.modelValue.includes(option.value) : option.value === props.modelValue;
const chips = computed(() => {
  const options = new Map(allOptions.value.map((option) => [option.value, option]));
  return chosenValues.value.map((value) => {
    const option = options.get(value);
    const label = option?.label ?? value;
    return { value, label, words: option?.chip ?? label, address: option?.address };
  });
});

const text = ref('');
const searching = ref(false);
const open = ref(false);
const active = ref(-1);

const writesWords = computed(() => props.wordsAreValue && props.acceptsTyped && !props.multiple);

watch(
  () => props.modelValue,
  () => {
    if (props.multiple) return;
    const fromTheWords = writesWords.value
      ? props.modelValue === text.value.trim()
      : !props.modelValue;
    if (searching.value && fromTheWords) return;
    text.value = chosenOption.value?.label ?? keptWords.value;
    searching.value = false;
  },
  { immediate: true },
);

const words = computed(() => (searching.value ? text.value.trim() : ''));

const holds = computed(() => props.holdsChoice && !props.multiple);
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) open.value = false;
  },
);
function nameTheChoice(): void {
  text.value = chosenOption.value?.label ?? keptWords.value;
  searching.value = false;
}

const matchedGroups = computed(() =>
  props.groups
    .filter((group) => group.options.length > 0)
    .map((group) => ({
      ...group,
      matched: words.value
        ? group.options.filter((option) => props.finds(option, words.value))
        : group.options,
    })),
);
const matchCount = computed(() =>
  matchedGroups.value.reduce((count, group) => count + group.matched.length, 0),
);
const namedOption = computed(() => {
  if (!props.acceptsTyped || !words.value) return undefined;
  const folded = words.value.toLowerCase();
  return (
    allOptions.value.find((option) => option.label === words.value) ??
    allOptions.value.find((option) => option.label.toLowerCase() === folded)
  );
});
const pinned = ref<ReadonlySet<string>>(new Set());
function pinTheChosen(lettingGo = false): void {
  if (props.multiple) pinned.value = new Set(chosenValues.value);
  else {
    const held = lettingGo ? undefined : chosenOption.value;
    pinned.value = new Set(held ? [held.value] : []);
  }
}
const leadRows = computed(() => {
  if (props.cap === undefined || matchCount.value <= props.cap) return [];
  return matchedGroups.value
    .flatMap((group) => group.matched)
    .filter((option) => pinned.value.has(option.value) || option === namedOption.value);
});
const cappedGroups = computed(() => {
  const led = new Set(leadRows.value);
  let room = Math.max((props.cap ?? Infinity) - led.size, 0);
  return matchedGroups.value.flatMap((group) => {
    const shown = group.matched.filter((option) => !led.has(option)).slice(0, room);
    room -= shown.length;
    const emptied = group.matched.length === 0 && props.hidesEmptiedGroups;
    return (group.matched.length > 0 && shown.length === 0) || emptied ? [] : [{ ...group, shown }];
  });
});
const typedOption = computed<PickerOption | undefined>(() => {
  if (!props.acceptsTyped || !words.value || namedOption.value) return undefined;
  const folded = words.value.toLowerCase();
  const value = chosenValues.value.find((chosen) => chosen.toLowerCase() === folded) ?? words.value;
  return { value, label: `Use "${value}"` };
});
type ShownGroup = (typeof cappedGroups.value)[number];
const leadGroup = (options: PickerOption[], testid?: string): ShownGroup => ({
  testid,
  options,
  matched: options,
  shown: options,
});
const shownGroups = computed(() => {
  const option = typedOption.value;
  return [
    ...(leads.value.length ? [leadGroup(leads.value, `${props.testid}-leads`)] : []),
    ...(option ? [leadGroup([option], `${props.testid}-typed`)] : []),
    ...(leadRows.value.length ? [leadGroup(leadRows.value)] : []),
    ...cappedGroups.value,
  ];
});
const shownOptions = computed(() => shownGroups.value.flatMap((group) => group.shown));
const nothingShown = computed(
  () =>
    Boolean(words.value) &&
    shownOptions.value.length === leads.value.length &&
    cappedGroups.value.length <= 1,
);
const moreCount = computed(
  () =>
    matchCount.value -
    leadRows.value.length -
    cappedGroups.value.reduce((count, group) => count + group.shown.length, 0),
);
function rowFrom(from: number, step: 1 | -1): number {
  const rows = shownOptions.value;
  for (let at = from + step; at >= 0 && at < rows.length; at += step) {
    if (!rows[at]!.disabled) return at;
  }
  return from;
}
const firstRow = computed(() => {
  const named = namedOption.value?.disabled ? undefined : namedOption.value;
  const at = named ? shownOptions.value.indexOf(named) : -1;
  if (at >= 0) return at;
  if (!words.value || !leads.value.length) return rowFrom(-1, 1);
  return shownOptions.value.findIndex(
    (option, index) =>
      !option.disabled && (index >= leads.value.length || props.finds(option, words.value)),
  );
});
const hasRows = computed(() => hasChoices.value || Boolean(typedOption.value));
const groupStarts = computed(() => {
  let at = 0;
  return shownGroups.value.map((group) => {
    const start = at;
    at += group.shown.length;
    return start;
  });
});

const activeId = computed(() =>
  open.value && active.value >= 0 ? optionId(active.value) : undefined,
);

const fieldDescribedBy = computed(
  () =>
    [props.describedBy, open.value && moreCount.value > 0 ? moreId : undefined]
      .filter(Boolean)
      .join(' ') || undefined,
);

const list = ref<HTMLElement | null>(null);
let pointedAt = false;
function pointAt(index: number): void {
  if (active.value === index) return;
  pointedAt = true;
  active.value = index;
}
watch(active, async (index) => {
  if (pointedAt) {
    pointedAt = false;
    return;
  }
  await nextTick();
  const option = list.value?.querySelector<HTMLElement>(`#${CSS.escape(optionId(index))}`);
  option?.scrollIntoView?.({ block: 'nearest' });
});

const field = ref<HTMLInputElement | null>(null);
watch([open, text], async ([isOpen]) => {
  if (!isOpen || props.listOver) return;
  await nextTick();
  list.value?.scrollIntoView?.({ block: 'nearest' });
  field.value?.scrollIntoView?.({ block: 'nearest' });
});

const chipList = ref<HTMLElement | null>(null);

function openList(): void {
  if (open.value || !hasRows.value || props.disabled) return;
  pinTheChosen();
  open.value = true;
  const chosenAt = shownOptions.value.findIndex(
    (option) => option.value === props.modelValue && !option.disabled,
  );
  const heldUndrawn = chosenOption.value || keptWords.value;
  active.value = chosenAt >= 0 ? chosenAt : heldUndrawn ? -1 : firstRow.value;
  if (heldUndrawn && !(writesWords.value && searching.value)) field.value?.select();
}

function show(): boolean {
  if (props.disabled) return false;
  field.value?.focus();
  openList();
  return open.value;
}

function showChoice(): void {
  if (!searching.value) nameTheChoice();
}

defineExpose({ show, showChoice });

function choose(option: PickerOption): void {
  if (option.disabled) return;
  if (props.multiple) {
    emit(
      'update:modelValue',
      isChosen(option)
        ? props.modelValue.filter((value) => value !== option.value)
        : [...props.modelValue, option.value],
    );
    if (text.value) field.value?.select();
    return;
  }
  if (props.clearsOnChoice) text.value = '';
  else text.value = option === typedOption.value ? option.value : option.label;
  searching.value = false;
  open.value = false;
  active.value = -1;
  emit('update:modelValue', option.value);
}

function typed(): void {
  pinTheChosen(!props.multiple && !holds.value);
  searching.value = true;
  open.value = hasRows.value;
  active.value = firstRow.value;
  if (writesWords.value) {
    emit('update:modelValue', text.value.trim());
    return;
  }
  if (!props.multiple && !holds.value && props.modelValue) emit('update:modelValue', '');
}

function keepTheWords(): void {
  if (!props.acceptsTyped || holds.value) return;
  const option = namedOption.value ?? (writesWords.value ? undefined : typedOption.value);
  if (!option || option.disabled || (writesWords.value && option.value === props.modelValue))
    return;
  if (!props.multiple) choose(option);
  else if (!isChosen(option)) emit('update:modelValue', [...props.modelValue, option.value]);
}

async function removeChip(at: number): Promise<void> {
  const focusWasOnChip = chipList.value?.contains(document.activeElement);
  emit(
    'update:modelValue',
    chosenValues.value.filter((_, index) => index !== at),
  );
  if (!focusWasOnChip) return;
  await nextTick();
  const buttons = chipList.value?.querySelectorAll('button');
  (buttons?.[at] ?? buttons?.[at - 1] ?? field.value)?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  pressing = false;
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      if (!open.value) openList();
      else active.value = rowFrom(active.value, 1);
      return;
    case 'ArrowUp':
      event.preventDefault();
      if (!open.value) openList();
      else active.value = active.value < 0 ? rowFrom(-1, 1) : rowFrom(active.value, -1);
      return;
    case 'Enter': {
      if (!open.value) return keepTheWords();
      event.preventDefault();
      const option = shownOptions.value[active.value];
      if (option) choose(option);
      else open.value = false;
      return;
    }
    case 'Escape':
      if (!open.value && !(holds.value && searching.value)) return;
      event.preventDefault();
      event.stopPropagation();
      open.value = false;
      if (holds.value) nameTheChoice();
      return;
    case 'Backspace':
      if (!props.multiple || text.value || event.repeat || !chosenValues.value.length) return;
      emit('update:modelValue', chosenValues.value.slice(0, -1));
      return;
  }
}

function leave(): void {
  open.value = false;
  keepTheWords();
  if (props.multiple) {
    text.value = '';
    searching.value = false;
  } else if (searching.value) {
    nameTheChoice();
  }
}

let pressing = false;
function pressStarted(event: MouseEvent): void {
  if (event.button === 0) pressing = true;
}
function pressEnded(): void {
  pressing = false;
  const leftTheField = () => open.value && document.activeElement !== field.value;
  if (leftTheField()) keepTheWords();
  setTimeout(() => {
    if (leftTheField()) leave();
  });
}
function listenForPresses(listening: boolean): void {
  const listen = listening ? window.addEventListener : window.removeEventListener;
  listen('mousedown', pressStarted, true);
  listen('mouseup', pressEnded, true);
}
watch(open, (isOpen) => {
  listenForPresses(isOpen);
  if (!isOpen) pressing = false;
});
onBeforeUnmount(() => listenForPresses(false));

function onBlur(): void {
  if (!pressing) leave();
}

function onFocus(): void {
  if (!searching.value && text.value) field.value?.select();
}
</script>

<template>
  <div
    class="search-picker"
    :class="{ 'search-picker--list-over': listOver }"
    :data-testid="testid"
  >
    <label :class="hideLabel ? 'visually-hidden' : 'field-label'" :for="inputId">{{ label }}</label>
    <ul
      v-if="chips.length"
      ref="chipList"
      class="search-picker-chips"
      :aria-label="`${label}, chosen`"
      :data-testid="`${testid}-chips`"
      @mousedown.prevent
    >
      <li
        v-for="(chip, at) in chips"
        :key="chip.value"
        class="chip chip--neutral search-picker-chip"
        :data-testid="`${testid}-chip`"
      >
        <span class="search-picker-chip-label" :data-testid="`${testid}-chip-label`"
          ><EmailAddress v-if="chip.address" :words="chip.words" /><template v-else>{{
            chip.words
          }}</template></span
        >
        <button
          type="button"
          class="search-picker-chip-remove"
          data-dialog-not-first
          :disabled="disabled"
          :data-testid="`${testid}-chip-remove`"
          @click="removeChip(at)"
        >
          <IconCloseRound aria-hidden="true" />
          <span class="visually-hidden">Remove {{ chip.label }}</span>
        </button>
      </li>
    </ul>
    <input
      :id="inputId"
      ref="field"
      v-model="text"
      type="text"
      role="combobox"
      class="field"
      :class="{ 'field--compact': compact }"
      autocomplete="off"
      spellcheck="false"
      aria-autocomplete="list"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="listId"
      :aria-activedescendant="activeId"
      :aria-describedby="fieldDescribedBy"
      :aria-invalid="invalid ? 'true' : undefined"
      :disabled="disabled"
      :placeholder="placeholder"
      :data-testid="`${testid}-input`"
      @input="typed"
      @click="openList"
      @keydown="onKeydown"
      @focus="onFocus"
      @blur="onBlur"
    />
    <div
      v-if="open"
      ref="list"
      class="search-picker-list"
      :data-testid="`${testid}-list`"
      @mousedown.prevent
    >
      <ScrollBox
        :testid="`${testid}-list-rows`"
        :shade-testid="`${testid}-list`"
        :listbox="{ id: listId, label, multiple }"
      >
        <div
          class="search-picker-rows"
          :class="{ 'search-picker-rows--line-under': moreCount > 0 || nothingShown }"
        >
          <div
            v-for="(group, g) in shownGroups"
            :key="group.label ?? g"
            role="group"
            :aria-labelledby="group.label ? `${id}-group-${g}` : undefined"
            class="search-picker-group"
            :data-testid="group.testid"
          >
            <div
              v-if="group.label"
              :id="`${id}-group-${g}`"
              class="search-picker-group-label"
              :data-testid="`${testid}-group-label`"
            >
              {{ group.label }}
            </div>
            <div
              v-for="(option, o) in group.shown"
              :id="optionId(groupStarts[g]! + o)"
              :key="option.value"
              role="option"
              class="search-picker-option"
              :class="{
                'search-picker-option--active': active === groupStarts[g]! + o,
                'search-picker-option--several': multiple,
                'search-picker-option--disabled': option.disabled,
              }"
              :aria-selected="isChosen(option) ? 'true' : 'false'"
              :aria-disabled="option.disabled ? 'true' : undefined"
              :data-value="option.value"
              :data-active="active === groupStarts[g]! + o ? 'true' : undefined"
              :data-testid="`${testid}-option`"
              @click="choose(option)"
              @mousemove="option.disabled || pointAt(groupStarts[g]! + o)"
            >
              <IconCheck
                v-if="multiple && isChosen(option)"
                class="search-picker-option-tick"
                :data-testid="`${testid}-option-tick`"
              />
              <span class="search-picker-option-label" :data-testid="`${testid}-option-label`"
                ><EmailAddress v-if="option.address" :words="option.label" /><template v-else>{{
                  option.label
                }}</template></span
              >
              <span v-if="option.detail" class="search-picker-option-detail">{{
                option.detail
              }}</span>
            </div>
            <p
              v-if="group.label && !group.shown.length && cappedGroups.length > 1"
              class="search-picker-none"
            >
              None match "{{ words }}".
            </p>
          </div>
        </div>
      </ScrollBox>
      <p v-if="nothingShown" class="search-picker-none" :data-testid="`${testid}-none`">
        {{ noneWord ?? 'Nobody' }} matches "{{ words }}".
      </p>
      <p
        v-if="moreCount > 0"
        :id="moreId"
        class="search-picker-more"
        :data-testid="`${testid}-more`"
      >
        {{ moreCount }} more, type to narrow
      </p>
    </div>
  </div>
</template>

<style scoped>
.search-picker {
  display: flex;
  flex-direction: column;
}

.search-picker .field[aria-invalid='true'] {
  border-color: var(--mm-red);
}

.search-picker-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  min-width: 0;
  margin: 0 0 var(--space-2);
  padding: 0;
  list-style: none;
}

.search-picker-chip {
  max-width: 100%;
  padding-block: 0;
  padding-right: 0;
  white-space: normal;
}

.search-picker-chip-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.search-picker-chip-remove {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-pill);
  background: none;
  color: inherit;
  cursor: pointer;
}

.search-picker-chip-remove:hover:not(:disabled) {
  background: var(--mm-border);
}

.search-picker-chip-remove:disabled {
  color: var(--mm-text-muted-on-beige);
  cursor: not-allowed;
}

.search-picker-chip-remove svg {
  width: var(--space-3);
  height: var(--space-3);
}

.search-picker-list {
  display: flex;
  flex-direction: column;
  max-height: 240px;
  margin-top: var(--space-1);
  overflow: hidden;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.search-picker--list-over {
  position: relative;
}

.search-picker--list-over .search-picker-list {
  position: absolute;
  top: 100%;
  right: 0;
  left: 0;
  z-index: 1;
  box-shadow: var(--shadow-card);
}

.search-picker-rows {
  padding: var(--space-1) 0;
}

.search-picker-rows--line-under {
  padding-bottom: 0;
}

.search-picker-group-label {
  padding: var(--space-2) var(--space-3) var(--space-1);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.search-picker-option {
  --row-inset: max(var(--space-1), calc((var(--target-min) - 1lh) / 2));
  scroll-margin-block: var(--edge-shade-depth);
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--space-3);
  min-height: var(--target-min);
  /* stylelint-disable-next-line declaration-property-value-allowed-list -- the row's inset, which centres one line in a --target-min target: a length from that token, not a spacing step */
  padding: var(--row-inset) var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.search-picker-option--active {
  background: var(--mm-beige);
}

.search-picker-option--several {
  position: relative;
  padding-left: calc(var(--space-3) + var(--space-6));
}

.search-picker-option-tick {
  position: absolute;
  top: calc(var(--row-inset) + (1lh - var(--space-4)) / 2);
  left: var(--space-3);
  width: var(--space-4);
  height: var(--space-4);
}

.search-picker-option[aria-selected='true'] .search-picker-option-label {
  font-weight: 600;
}

.search-picker-option--disabled {
  color: var(--mm-text-muted);
  cursor: not-allowed;
}

.search-picker-option-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.search-picker-option-detail {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.search-picker-none {
  margin: 0;
  padding: var(--space-1) var(--space-3) var(--space-2);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.search-picker-list > .search-picker-none {
  flex: none;
  padding-bottom: var(--space-3);
}

.search-picker-more {
  display: flex;
  flex: none;
  align-items: center;
  min-height: var(--space-8);
  margin: 0;
  padding: 0 var(--space-3);
  border-top: 1px solid var(--mm-border);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
