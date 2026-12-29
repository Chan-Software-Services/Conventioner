<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { FOCUSABLE } from '@/utils/focusable';

const props = withDefaults(
  defineProps<{
    axis?: 'y' | 'x' | 'both';
    tone?: 'light' | 'bar';
    testid?: string;
    shadeTestid?: string;
    label?: string;
    focusable?: boolean;
    fieldsLeaveTheStop?: boolean;
    listbox?: { id: string; label: string; multiple?: boolean };
  }>(),
  { axis: 'y', tone: 'light' },
);

const scroller = ref<HTMLElement | null>(null);
const content = ref<HTMLElement | null>(null);

const more = reactive({ top: false, bottom: false, left: false, right: false });
const overflows = ref(false);
const needsStop = ref(false);

const SHADES = ['top', 'bottom', 'left', 'right'] as const;
const shades = computed(() => SHADES.filter((edge) => more[edge]));
const shadePrefix = computed(() => props.shadeTestid ?? props.testid);
const isRegion = computed(() => !!props.label && (props.focusable || overflows.value));
const isStop = computed(() => !props.listbox && (props.focusable || needsStop.value));
const stopIndex = computed(() => (isStop.value ? 0 : props.listbox ? -1 : undefined));

const TEXT_ENTRY =
  'textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type=checkbox], ' +
  '[type=button], [type=submit], [type=reset], [type=image], [type=file], [type=color])';

function holdsFocusable(box: HTMLElement): boolean {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].some(
    (element) =>
      !(props.fieldsLeaveTheStop && element.matches(TEXT_ENTRY)) &&
      (element.checkVisibility?.({ checkVisibilityCSS: true }) ?? true),
  );
}

function measure() {
  const box = scroller.value;
  if (!box) return;
  const down = props.axis !== 'x';
  const across = props.axis !== 'y';
  more.top = down && box.scrollTop > 0;
  more.bottom = down && box.scrollTop + box.clientHeight < box.scrollHeight - 1;
  more.left = across && box.scrollLeft > 0;
  more.right = across && box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
  overflows.value = more.top || more.bottom || more.left || more.right;
  needsStop.value =
    document.activeElement === box ||
    (overflows.value && !!content.value && !holdsFocusable(content.value));
}

const KEEP_IN_SIGHT = 'data-keep-in-sight';
const MOVES_BY_HAND = ['pointerdown', 'wheel', 'keydown', 'focusin'] as const;
let followed: Element | null = null;
let movedByHand = false;

function leaveWhereItIsPut() {
  movedByHand = true;
}

function centreTheKeptItem({ evenIfUnchanged }: { evenIfUnchanged: boolean }) {
  const box = scroller.value;
  if (!box || props.axis === 'y') return;
  const item = box.querySelector(`[${KEEP_IN_SIGHT}]`);
  if (item !== followed) movedByHand = false;
  if (item && (evenIfUnchanged || item !== followed)) {
    const own = item.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    box.scrollLeft += (own.left + own.right - frame.left - frame.right) / 2;
  }
  followed = item;
}

function onResize() {
  centreTheKeptItem({ evenIfUnchanged: !movedByHand });
  measure();
}

function onContentChange() {
  centreTheKeptItem({ evenIfUnchanged: false });
  measure();
}

let resizes: ResizeObserver | null = null;
let changes: MutationObserver | null = null;

onMounted(() => {
  const box = scroller.value!;
  const inner = content.value!;
  for (const move of MOVES_BY_HAND) {
    box.addEventListener(move, leaveWhereItIsPut, { passive: true });
  }
  onContentChange();
  if (typeof ResizeObserver !== 'undefined') {
    resizes = new ResizeObserver(onResize);
    resizes.observe(box);
    resizes.observe(inner);
  }
  changes = new MutationObserver(onContentChange);
  changes.observe(inner, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'tabindex', 'href', 'hidden', 'contenteditable', KEEP_IN_SIGHT],
  });
});

onUnmounted(() => {
  resizes?.disconnect();
  changes?.disconnect();
});

defineExpose({ scroller });
</script>

<template>
  <div
    class="scroll-box"
    :class="tone === 'light' ? undefined : `scroll-box--${tone}`"
    data-scroll-box
  >
    <div
      ref="scroller"
      class="scroll-box__scroller"
      :class="`scroll-box__scroller--${axis}`"
      :data-testid="testid"
      :id="listbox?.id"
      :role="listbox ? 'listbox' : isRegion ? 'region' : undefined"
      :aria-label="listbox?.label ?? (isRegion ? label : undefined)"
      :aria-multiselectable="listbox?.multiple ? 'true' : undefined"
      :tabindex="stopIndex"
      :data-scroll-stop="isStop ? '' : undefined"
      @scroll="measure"
      @blur="measure"
    >
      <div ref="content" class="scroll-box__content">
        <slot />
      </div>
    </div>
    <div
      v-for="edge in shades"
      :key="edge"
      class="scroll-box__shade"
      :class="`scroll-box__shade--${edge}`"
      aria-hidden="true"
      :data-testid="shadePrefix ? `${shadePrefix}-shade-${edge}` : undefined"
    ></div>
  </div>
</template>

<style scoped>
.scroll-box {
  --scroll-box-shade: var(--edge-shade);

  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.scroll-box--bar {
  --scroll-box-shade: var(--bar-shade);
}

.scroll-box__scroller {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.scroll-box__scroller--y {
  overflow-y: auto;
  overscroll-behavior-y: contain;
}

.scroll-box__scroller--x {
  overflow: var(--scroll-box-overflow);
}

.scroll-box__scroller--both {
  overflow: auto;
  overscroll-behavior-y: contain;
}

.scroll-box__scroller:focus-visible {
  border-radius: var(--radius-control);
  box-shadow: var(--focus-halo-inset);
}

.scroll-box__content {
  display: flow-root;
  min-width: 0;
}

.scroll-box__scroller--x > .scroll-box__content,
.scroll-box__scroller--both > .scroll-box__content {
  width: fit-content;
  min-width: 100%;
}

.scroll-box__shade {
  position: absolute;
  z-index: 1;
  pointer-events: none;
}

.scroll-box__shade--top,
.scroll-box__shade--bottom {
  inset-inline: 0;
  height: var(--edge-shade-depth);
}

.scroll-box__shade--left,
.scroll-box__shade--right {
  inset-block: 0;
  width: var(--edge-shade-depth);
}

.scroll-box__shade--top {
  top: 0;
  background: linear-gradient(to bottom, var(--scroll-box-shade), transparent);
}

.scroll-box__shade--bottom {
  bottom: 0;
  background: linear-gradient(to top, var(--scroll-box-shade), transparent);
}

.scroll-box__shade--left {
  left: 0;
  background: linear-gradient(to right, var(--scroll-box-shade), transparent);
}

.scroll-box__shade--right {
  right: 0;
  background: linear-gradient(to left, var(--scroll-box-shade), transparent);
}

@media print {
  .scroll-box {
    overflow: visible !important;
  }

  .scroll-box__scroller {
    overflow: visible;
  }

  .scroll-box__scroller--x > .scroll-box__content,
  .scroll-box__scroller--both > .scroll-box__content {
    width: auto;
  }

  .scroll-box__shade {
    display: none;
  }
}
</style>
