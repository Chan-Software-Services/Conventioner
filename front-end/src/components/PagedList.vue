<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import ReadFailed from '@/components/ReadFailed.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { FOCUSABLE } from '@/utils/focusable';

const props = withDefaults(
  defineProps<{
    hasMore: boolean;
    loading?: boolean;
    error?: string;
    box?: 'own' | 'parent';
    label?: string;
    testid: string;
  }>(),
  { loading: false, error: '', box: 'own', label: undefined },
);

const emit = defineEmits<{
  more: [];
}>();

defineSlots<{ default: () => unknown }>();

const rows = ref<HTMLElement | null>(null);
const sentinel = ref<HTMLElement | null>(null);
const failed = ref<HTMLElement | null>(null);

const drawsSentinel = computed(() => props.hasMore && !props.error);

const boxProps = computed(() =>
  props.box === 'own'
    ? { axis: 'y', label: props.label, testid: `${props.testid}-box` }
    : { 'data-testid': `${props.testid}-box` },
);

let inView: IntersectionObserver | null = null;
let changes: MutationObserver | null = null;

function observeSentinel() {
  inView?.disconnect();
  if (sentinel.value) inView?.observe(sentinel.value);
}

onMounted(() => {
  if (typeof IntersectionObserver !== 'undefined') {
    inView = new IntersectionObserver((seen) => {
      if (seen.at(-1)?.isIntersecting && !props.loading) emit('more');
    });
  }
  observeSentinel();
  changes = new MutationObserver(observeSentinel);
  changes.observe(rows.value!, { childList: true, subtree: true });
});

onUnmounted(() => {
  inView?.disconnect();
  changes?.disconnect();
});

watch(() => props.loading, observeSentinel, { flush: 'post' });

function readerAtEnd(): boolean {
  const scroller = rows.value?.closest('.scroll-box__scroller');
  if (!rows.value || !scroller) return false;
  return rows.value.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 1;
}

watch(
  () => props.error,
  async (error) => {
    if (!error || !readerAtEnd()) return;
    await nextTick();
    failed.value?.scrollIntoView({ block: 'nearest' });
  },
);

function controls(): HTMLElement[] {
  return [...(rows.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
    (control) => control.checkVisibility?.({ checkVisibilityCSS: true }) ?? true,
  );
}

let triedFrom: Set<HTMLElement> | null = null;

function tryAgain() {
  triedFrom = new Set(controls());
  rows.value?.focus({ preventScroll: true });
  emit('more');
}

watch(
  () => props.loading,
  (onItsWay) => {
    if (onItsWay || !triedFrom) return;
    const before = triedFrom;
    triedFrom = null;
    if (document.activeElement !== rows.value) return;
    if (props.error) failed.value?.querySelector('button')?.focus();
    else
      controls()
        .find((control) => !before.has(control))
        ?.focus();
  },
  { flush: 'post' },
);
</script>

<template>
  <component
    :is="box === 'own' ? ScrollBox : 'div'"
    class="paged-list"
    :class="`paged-list--${box}`"
    v-bind="boxProps"
  >
    <div class="paged-list__content">
      <div ref="rows" class="paged-list__rows" tabindex="-1">
        <slot />
        <div
          v-if="drawsSentinel"
          ref="sentinel"
          class="paged-list__sentinel"
          aria-hidden="true"
          :data-testid="`${testid}-sentinel`"
        ></div>
      </div>
      <p class="paged-list__loading" role="status" :data-testid="`${testid}-loading`">
        <template v-if="loading">Loading…</template>
      </p>
      <div v-if="error" ref="failed" class="paged-list__failed">
        <ReadFailed :name="testid" :message="error" @retry="tryAgain" />
      </div>
    </div>
  </component>
</template>

<style scoped>
.paged-list {
  min-width: 0;
}

.paged-list--own {
  max-height: min(28rem, 45dvh);
  overflow: hidden;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.paged-list--own :deep(.scroll-box__scroller) {
  overscroll-behavior-y: auto;
}

.paged-list--own .paged-list__content {
  padding: var(--space-2) var(--space-3);
}

.paged-list__rows {
  position: relative;
}

.paged-list__sentinel {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  height: 12rem;
  max-height: 100%;
  pointer-events: none;
}

.paged-list__loading {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.paged-list__loading:not(:empty) {
  padding-top: var(--space-2);
}

.paged-list__failed {
  scroll-margin-block-end: var(--space-6);
}

.paged-list__content :deep(.read-failed) {
  margin: var(--space-2) 0 0;
}

@media print {
  .paged-list--own {
    max-height: none;
  }
}
</style>
