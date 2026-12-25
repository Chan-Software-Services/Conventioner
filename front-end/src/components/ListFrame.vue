<script lang="ts">
export const LIST_FIND_FROM = 12;
</script>

<script setup lang="ts" generic="T">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ReadFailed from '@/components/ReadFailed.vue';
import ToolRow from '@/components/ToolRow.vue';
import { withoutQueryKey } from '@/utils/routeQuery';

const props = withDefaults(
  defineProps<{
    items: T[];
    wholeCount?: number;
    filterKey?: string;
    finds?: (item: T, words: string) => boolean;
    itemKey: (item: T) => string;
    noun: { one: string; many: string };
    pageSize?: number;
    showAll?: boolean;
    findFrom?: number;
    findKey?: string;
    findLabel?: string;
    labelAsPlaceholder?: boolean;
    pinnedTools?: boolean;
    state?: 'ready' | 'loading' | 'failed';
    failedMessage?: string;
    testid: string;
  }>(),
  {
    wholeCount: undefined,
    filterKey: undefined,
    finds: undefined,
    findLabel: undefined,
    pageSize: 50,
    findFrom: LIST_FIND_FROM,
    state: 'ready',
    findKey: undefined,
    failedMessage: undefined,
  },
);

const emit = defineEmits<{
  retry: [];
  drawn: [rows: T[], left: number];
}>();

defineSlots<{
  filters?: () => unknown;
  aboveRows?: () => unknown;
  row?: (scope: { item: T; index: number }) => unknown;
  rows?: (scope: { rows: T[] }) => unknown;
  empty?: () => unknown;
  failed?: () => unknown;
}>();

const route = useRoute();
const router = useRouter();
const fieldId = `${useId()}-find`;

const heldHere = defineModel<string>('words', { default: '' });

const typed = computed(() => {
  if (!props.findKey) return heldHere.value;
  const asked = route.query[props.findKey];
  return typeof asked === 'string' ? asked : '';
});
const trimmed = computed(() => typed.value.trim());

function setTyped(value: string): void {
  const key = props.findKey;
  if (!key) {
    heldHere.value = value;
    return;
  }
  void router.replace({
    query: value.trim() ? { ...route.query, [key]: value } : withoutQueryKey(route.query, key),
  });
}

const field = ref<HTMLInputElement>();
const fieldKept = ref(false);
const showsField = computed(
  () =>
    Boolean(props.finds) &&
    ((props.wholeCount ?? props.items.length) > props.findFrom ||
      typed.value !== '' ||
      fieldKept.value),
);

const found = computed(() => {
  const { finds } = props;
  return finds && trimmed.value
    ? props.items.filter((item) => finds(item, trimmed.value))
    : props.items;
});

const pages = ref(1);
const rowsShown = computed(() => found.value.slice(0, pages.value * props.pageSize));
const rowsLeft = computed(() => found.value.length - rowsShown.value.length);
const nextPageRows = computed(() => Math.min(props.pageSize, rowsLeft.value));
const folds = computed(
  () => props.showAll && !rowsLeft.value && found.value.length > props.pageSize,
);
const moreWords = computed(() => {
  if (folds.value) return 'Show fewer';
  return props.showAll ? `Show all ${found.value.length}` : `Show ${nextPageRows.value} more`;
});
const showsCount = computed(
  () => rowsLeft.value > 0 || (props.showAll ? showsField.value : Boolean(props.finds)),
);

watch([trimmed, () => props.filterKey], () => {
  pages.value = 1;
});
const onScreen = computed(() => (props.state === 'ready' ? rowsShown.value : []));
watch(onScreen, (drawn) => emit('drawn', drawn, drawn.length ? rowsLeft.value : 0), {
  immediate: true,
});
const itemKeys = computed(() => props.items.map(props.itemKey).join('\n'));
watch(itemKeys, () => {
  fieldKept.value = document.activeElement === field.value;
});

const countLine = computed(() => {
  const total = props.items.length;
  const matching = found.value.length;
  if (trimmed.value) {
    if (!matching) return `Nothing matches "${trimmed.value}"`;
    return `${matching} of ${total} ${matching === 1 ? 'matches' : 'match'} "${trimmed.value}"`;
  }
  const whole = props.wholeCount ?? total;
  const narrowed = total < whole;
  if (rowsLeft.value) {
    const showing = `Showing ${rowsShown.value.length} of ${total}`;
    return narrowed ? `${showing} (${whole} in all)` : showing;
  }
  if (narrowed) return `${total} of ${whole} ${props.noun.many}`;
  return `${total} ${total === 1 ? props.noun.one : props.noun.many}`;
});

const frame = ref<HTMLElement>();
const moreButton = ref<HTMLButtonElement>();

async function showMore(): Promise<void> {
  if (folds.value) {
    pages.value = 1;
    await nextTick();
    moreButton.value?.scrollIntoView({ block: 'center' });
    return;
  }
  const firstNew = rowsShown.value.length;
  pages.value = props.showAll ? Infinity : pages.value + 1;
  await nextTick();
  frame.value?.querySelectorAll<HTMLElement>('[data-list-row]')[firstNew]?.focus();
}
</script>

<template>
  <div
    ref="frame"
    class="list-frame"
    :class="{ 'list-frame--pinned-tools': pinnedTools }"
    :data-testid="testid"
  >
    <component
      :is="pinnedTools ? ToolRow : 'div'"
      v-if="showsField || $slots.filters"
      v-bind="pinnedTools ? { testid: `${testid}-tools` } : { 'data-testid': `${testid}-tools` }"
      :class="pinnedTools ? 'list-frame__tools--pinned' : 'list-frame__tools'"
    >
      <div v-if="showsField" class="list-frame__find">
        <label
          class="field-label"
          :class="{ 'visually-hidden': labelAsPlaceholder }"
          :for="fieldId"
          >{{ findLabel }}</label
        >
        <input
          :id="fieldId"
          ref="field"
          :value="typed"
          :placeholder="labelAsPlaceholder ? findLabel : undefined"
          type="search"
          autocomplete="off"
          class="field"
          :class="{ 'field--compact': pinnedTools }"
          :name="`${testid}-find`"
          :data-testid="`${testid}-find`"
          @input="setTyped(($event.target as HTMLInputElement).value)"
          @focus="fieldKept = true"
          @keydown.enter.prevent
        />
      </div>
      <div v-if="$slots.filters" class="list-frame__filters"><slot name="filters" /></div>
    </component>

    <slot name="aboveRows" />

    <p
      v-if="state === 'loading'"
      class="list-frame__words"
      role="status"
      :data-testid="`${testid}-loading`"
    >
      Loading {{ noun.many }}…
    </p>
    <slot v-else-if="state === 'failed'" name="failed">
      <ReadFailed
        :name="testid"
        :message="failedMessage ?? `The ${noun.many} could not be loaded.`"
        @retry="$emit('retry')"
      />
    </slot>
    <div v-else-if="!items.length" class="list-frame__words" :data-testid="`${testid}-empty`">
      <slot name="empty">
        <p>No {{ noun.many }}.</p>
      </slot>
    </div>
    <template v-else>
      <p
        v-if="showsCount"
        class="list-frame__words list-frame__count"
        role="status"
        :data-testid="`${testid}-count`"
      >
        {{ countLine }}
      </p>
      <slot v-if="found.length && $slots.rows" name="rows" :rows="rowsShown" />
      <ul v-else-if="found.length" class="list-frame__rows" :data-testid="`${testid}-rows`">
        <li
          v-for="(item, index) in rowsShown"
          :key="itemKey(item)"
          data-list-row
          tabindex="-1"
          class="list-frame__row"
          :data-testid="`${testid}-row`"
        >
          <slot name="row" :item="item" :index="index" />
        </li>
      </ul>
      <button
        v-if="rowsLeft || folds"
        ref="moreButton"
        type="button"
        class="btn btn--secondary list-frame__more"
        :data-testid="`${testid}-more`"
        @click="showMore"
      >
        {{ moreWords }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.list-frame {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 100%;
  min-width: 0;
}

.list-frame__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-3);
}

.list-frame__find {
  flex: 1 1 18rem;
  min-width: 0;
  max-width: 28rem;
}

.list-frame__filters {
  display: contents;
}

.list-frame__words,
.list-frame__words :deep(p) {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.list-frame__rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.list-frame__row {
  min-width: 0;
}

.list-frame__more {
  align-self: flex-start;
}

.list-frame__tools--pinned {
  margin-inline: calc(-1 * var(--space-6));
}

.list-frame--pinned-tools .list-frame__count {
  margin-block-end: calc(-1 * var(--space-2));
  font-size: var(--text-xs);
}

@media (width >= 1024px) {
  .list-frame__tools--pinned {
    position: sticky;
    top: calc(var(--banner-h) + var(--market-frame-h) + var(--pinned-tools-h));
    z-index: 9;
  }
}

@media (width <= 640px) {
  .list-frame__find {
    flex-basis: 100%;
    max-width: none;
  }

  .list-frame__tools--pinned {
    margin-inline: calc(-1 * var(--space-4));
  }
}
</style>
