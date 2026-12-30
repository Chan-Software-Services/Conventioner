<script setup lang="ts">
import { computed, nextTick, ref, watch, type FunctionalComponent } from 'vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { FOCUSABLE } from '@/utils/focusable';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import { useFocusGoesBack } from '@/utils/useFocusGoesBack';
import { useFocusStaysInside } from '@/utils/useFocusStaysInside';
import { useModalRoot } from '@/utils/useModalRoot';
import type { DialogSubmission } from '@/utils/useDialogSubmit';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    testid: string;
    confirmLabel?: string;
    confirmDisabled?: boolean;
    confirmDescribedBy?: string;
    closeDisabled?: boolean;
    cancelLabel?: string;
    destructive?: boolean;
    size?: 'narrow' | 'wide' | 'broad';
    scroll?: 'window' | 'body';
    fitsContentOnAPhone?: boolean;
    anchored?: boolean;
    error?: string;
    submission?: DialogSubmission | readonly DialogSubmission[];
  }>(),
  { size: 'narrow', cancelLabel: 'Cancel', scroll: 'window' },
);

const emit = defineEmits<{ close: []; submit: [] }>();

function onSubmit(event: Event) {
  event.preventDefault();
  emit('submit');
}

const submissions = computed<readonly DialogSubmission[]>(() => {
  const given = props.submission;
  if (!given) return [];
  return 'submit' in given ? [given] : given;
});
const sending = computed(() => submissions.value.some((submission) => submission.sending.value));

const held = computed(() => !!props.closeDisabled || sending.value);
const confirmOff = computed(() => !!props.confirmDisabled || sending.value);

const shownError = computed(() => {
  if (props.error) return props.error;
  const [only, ...others] = submissions.value;
  if (!props.confirmLabel || !only || others.length || only.says !== 'dialog') return '';
  return only.sentence.value;
});

function onInput() {
  for (const submission of submissions.value) submission.edit();
}

const pinned = computed(() => props.scroll === 'body');

const Unwrapped: FunctionalComponent = (_props, { slots }) => slots.default?.();

const whole = computed(() =>
  pinned.value
    ? {}
    : {
        class: 'dialog-whole',
        testid: `${props.testid}-scroll`,
        shadeTestid: props.testid,
        fieldsLeaveTheStop: true,
      },
);

function close() {
  if (!held.value) emit('close');
}

useEscapeToClose(() => props.open, close);

const modalRoot = useModalRoot(() => props.open);

const windowEl = ref<HTMLElement | null>(null);

function safeControls(): HTMLElement[] {
  const controls = windowEl.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [];
  return [...controls].filter(
    (control) =>
      !control.classList.contains('btn--destructive') &&
      !control.hasAttribute('data-dialog-not-first') &&
      !control.hasAttribute('data-dialog-close') &&
      !control.hasAttribute('data-scroll-stop'),
  );
}

async function focusInside() {
  const [control] = safeControls();
  if (control) {
    control.focus();
    return;
  }
  windowEl.value?.focus();
  await nextTick();
  if (document.activeElement !== windowEl.value) return;
  windowEl.value?.querySelector<HTMLElement>('[data-scroll-stop]')?.focus();
}

defineExpose({ focusInside });

useFocusGoesBack(() => props.open);
useFocusStaysInside(windowEl, safeControls, focusInside);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    await nextTick();
    const preferred = props.destructive
      ? windowEl.value?.querySelector<HTMLElement>(`[data-testid="${props.testid}-cancel-button"]`)
      : null;
    if (preferred) preferred.focus();
    else await focusInside();
  },
  { immediate: true },
);

watch(
  () => [held.value, confirmOff.value] as const,
  async ([isHeld, isOff], [wasHeld, wasOff]) => {
    const released = (wasHeld && !isHeld) || (wasOff && !isOff);
    if (!released || !props.open) return;
    await nextTick();
    if (!props.open) return;
    const active = document.activeElement;
    const kept =
      active &&
      active !== document.body &&
      (windowEl.value?.contains(active) || active.closest('[role="dialog"]'));
    if (!kept) await focusInside();
  },
);
</script>

<template>
  <div
    ref="modalRoot"
    class="dialog-container"
    :class="{ 'dialog-container--anchored': anchored }"
    :style="{ visibility: open ? 'visible' : 'hidden' }"
  >
    <div
      class="dialog-scrim"
      :style="{ opacity: open ? '100%' : '0%' }"
      :data-testid="`${testid}-background`"
      @click="close"
    ></div>

    <div
      v-if="open"
      ref="windowEl"
      class="dialog-window"
      :class="{
        'dialog-window--wide': size === 'wide',
        'dialog-window--broad': size === 'broad',
        'dialog-window--body': pinned,
        'dialog-window--fits': pinned && fitsContentOnAPhone,
      }"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      :data-testid="`${testid}-window`"
      tabindex="-1"
    >
      <button
        type="button"
        class="dialog-close"
        aria-label="Close"
        data-dialog-close
        :data-testid="`${testid}-close-button`"
        :disabled="held"
        @click="close"
      >
        &times;
      </button>

      <component :is="pinned ? Unwrapped : ScrollBox" v-bind="whole">
        <div class="dialog-parts">
          <h2 class="dialog-title"><EmailAddress :words="title" /></h2>

          <component
            :is="confirmLabel ? 'form' : 'div'"
            class="dialog-body"
            :class="{ 'dialog-body--pinned': pinned }"
            v-on="confirmLabel ? { submit: onSubmit, input: onInput } : {}"
          >
            <ScrollBox
              v-if="pinned"
              class="dialog-body-box"
              :testid="`${testid}-body`"
              :shade-testid="testid"
              fields-leave-the-stop
            >
              <div class="dialog-scrolled" :data-testid="`${testid}-scrolled`">
                <slot />
              </div>
            </ScrollBox>
            <slot v-else />

            <template v-if="$slots.tray">
              <ScrollBox v-if="pinned" class="dialog-tray" :testid="`${testid}-tray`">
                <div class="dialog-tray-parts">
                  <slot name="tray" />
                </div>
              </ScrollBox>
              <div v-else class="dialog-tray dialog-tray-parts" :data-testid="`${testid}-tray`">
                <slot name="tray" />
              </div>
            </template>

            <p v-if="shownError" class="dialog-error" role="alert" :data-testid="`${testid}-error`">
              {{ shownError }}
            </p>

            <footer v-if="confirmLabel || $slots.actions" class="dialog-actions">
              <slot name="actions">
                <button
                  type="button"
                  class="btn btn--secondary"
                  :data-testid="`${testid}-cancel-button`"
                  :disabled="held"
                  @click="close"
                >
                  {{ cancelLabel }}
                </button>
                <button
                  type="submit"
                  class="btn"
                  :class="destructive ? 'btn--destructive' : 'btn--primary'"
                  :disabled="confirmOff"
                  :aria-describedby="confirmDescribedBy"
                  :data-testid="`${testid}-submit-button`"
                >
                  {{ confirmLabel }}
                </button>
              </slot>
            </footer>
          </component>
        </div>
      </component>
    </div>
  </div>
</template>

<style scoped>
.dialog-container {
  position: fixed;
  inset: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 100;
}

.dialog-container--anchored {
  align-items: flex-start;
  padding-top: var(--space-12);
}

.dialog-container--anchored .dialog-window {
  max-height: calc(100vh - var(--space-12) - var(--space-6));
}

.dialog-scrim {
  position: fixed;
  inset: 0;
  background: var(--mm-scrim);
  opacity: 0%;
  transition: opacity 0.15s ease-in-out;
  z-index: 0;
}

.dialog-window {
  position: relative;
  z-index: 1;
  width: min(100% - 2 * var(--space-4), 26rem);
  max-height: calc(100vh - 2 * var(--space-6));
  overflow: hidden;

  display: flex;
  flex-direction: column;

  background: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.dialog-whole {
  flex: 1 1 auto;
}

.dialog-parts {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
  padding: var(--space-6);
}

.dialog-window--wide {
  width: min(100% - 2 * var(--space-4), 38rem);
}

.dialog-window--broad {
  width: min(100% - 2 * var(--space-4), 60rem);
}

.dialog-title {
  margin: 0;
  padding-right: calc(var(--space-8) + var(--space-2));
  overflow-wrap: anywhere;
  font-size: var(--text-lg);
  line-height: var(--leading);
  color: var(--mm-black);
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.dialog-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.dialog-window--body {
  max-height: 80dvh;
}

.dialog-container--anchored .dialog-window--body {
  max-height: 80dvh;
}

.dialog-window--body > .dialog-parts {
  flex: 1 1 auto;
  min-height: 0;
  gap: 0;
  padding: 0;
}

.dialog-window--body > .dialog-parts > .dialog-title {
  flex: none;
  padding: var(--space-6) calc(var(--space-12) + var(--space-4)) var(--space-2) var(--space-6);
}

.dialog-body--pinned {
  flex: 1 1 auto;
  min-height: 0;
  gap: 0;
}

.dialog-body--pinned > :last-child:not(.dialog-body-box) {
  margin-bottom: var(--space-4);
}

.dialog-body-box {
  flex: 1 1 auto;
}

.dialog-body-box:last-child .dialog-scrolled {
  padding-bottom: var(--space-6);
}

.dialog-scrolled {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
  padding: var(--space-2) var(--space-6);
}

.dialog-tray {
  min-width: 0;
  border-top: 1px solid var(--mm-border);
}

.dialog-tray-parts {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding-top: var(--space-3);
}

.dialog-body--pinned > .dialog-tray {
  flex: none;
  max-height: 40dvh;
}

.dialog-body--pinned .dialog-tray-parts {
  padding: var(--space-3) var(--space-6) var(--space-2);
}

.dialog-body--pinned > .dialog-error,
.dialog-body--pinned > .dialog-actions {
  flex: none;
  padding: var(--space-2) var(--space-6);
}

@media (width <= 640px) {
  .dialog-title {
    padding-right: calc(var(--space-8) + var(--space-3));
  }

  .dialog-window--body > .dialog-parts > .dialog-title {
    padding-right: calc(var(--space-12) + var(--space-4) + var(--space-1));
  }
}

@media (width <= 640px), (height <= 640px) {
  .dialog-window--body {
    height: calc(100dvh - 2 * var(--space-6));
    max-height: calc(100dvh - 2 * var(--space-6));
  }

  .dialog-container--anchored .dialog-window--body {
    height: calc(100dvh - var(--space-12) - var(--space-6));
    max-height: calc(100dvh - var(--space-12) - var(--space-6));
  }

  .dialog-window--body.dialog-window--fits {
    height: auto;
  }
}

.dialog-close {
  min-width: var(--target-min);
  min-height: var(--target-min);
  position: absolute;
  z-index: 1;
  top: calc(var(--space-6) + var(--text-lg) * var(--leading) / 2);
  right: var(--space-4);
  transform: translateY(-50%);
  background: var(--mm-white);
  border: 1px solid transparent;
  font-size: var(--text-xl);
  line-height: 1;
  /* stylelint-disable-next-line declaration-property-value-allowed-list -- less the border's width, not spacing: the box stays the size it was with no line */
  padding: calc(var(--space-hairline) - 1px) calc(var(--space-2) - 1px);
  color: var(--mm-text-muted);
  cursor: pointer;
}

.dialog-close:hover:not(:disabled) {
  color: var(--mm-black);
}

.dialog-close:disabled {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  border-color: var(--mm-border);
  cursor: not-allowed;
}
</style>
