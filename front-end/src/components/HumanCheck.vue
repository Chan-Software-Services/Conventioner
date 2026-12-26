<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import {
  HUMAN_CHECK_SITE_KEY,
  HumanCheckUnavailable,
  loadHumanCheck,
  PLACEHOLDER_TOKEN,
  type HumanCheckHandle,
  type Turnstile,
} from '@/utils/captcha';

const props = defineProps<{
  action: string;
  siteKey?: string;
}>();

const TOKEN_TIMEOUT_MS = 30_000;
const FLEXIBLE_FROM_PX = 300;

const siteKey = props.siteKey ?? HUMAN_CHECK_SITE_KEY;
const box = useTemplateRef<HTMLDivElement>('box');
let asking = false;
const drawn = ref(false);
let resizes: ResizeObserver | null = null;

let turnstile: Turnstile | null = null;
let widgetId: string | undefined;
let unmounted = false;
let held: string | null = null;
let failed: { lasting: boolean } | null = null;

interface Waiter {
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout> | null;
}
const waiters = new Set<Waiter>();

function startTimer(waiter: Waiter) {
  waiter.timer = setTimeout(() => {
    waiters.delete(waiter);
    waiter.reject(new HumanCheckUnavailable());
  }, TOKEN_TIMEOUT_MS);
}

function stopTimer(waiter: Waiter) {
  if (waiter.timer !== null) clearTimeout(waiter.timer);
  waiter.timer = null;
}

function fail(lasting: boolean) {
  failed = { lasting };
  for (const waiter of waiters) {
    stopTimer(waiter);
    waiter.reject(new HumanCheckUnavailable());
  }
  waiters.clear();
}

function gave(token: string) {
  held = token;
  if (!failed?.lasting) failed = null;
  for (const waiter of waiters) {
    stopTimer(waiter);
    waiter.resolve(token);
  }
  waiters.clear();
}

function token(): Promise<string> {
  if (!siteKey) return Promise.resolve(PLACEHOLDER_TOKEN);
  if (held !== null) return Promise.resolve(held);
  if (failed || unmounted) return Promise.reject(new HumanCheckUnavailable());
  return new Promise((resolve, reject) => {
    const waiter: Waiter = { resolve, reject, timer: null };
    waiters.add(waiter);
    if (!asking) startTimer(waiter);
  });
}

function reset() {
  if (unmounted) return;
  held = null;
  if (!failed?.lasting) failed = null;
  if (turnstile && widgetId !== undefined) turnstile.reset(widgetId);
}

defineExpose<HumanCheckHandle>({ token, reset });

onMounted(async () => {
  if (!siteKey || !box.value) return;
  resizes = new ResizeObserver(() => {
    drawn.value = (box.value?.getBoundingClientRect().height ?? 0) > 0;
  });
  resizes.observe(box.value);
  try {
    turnstile = await loadHumanCheck();
  } catch {
    fail(true);
    return;
  }
  if (unmounted || !box.value) return;
  widgetId = turnstile.render(box.value, {
    sitekey: siteKey,
    action: props.action,
    appearance: 'interaction-only',
    size: box.value.getBoundingClientRect().width >= FLEXIBLE_FROM_PX ? 'flexible' : 'compact',
    'refresh-expired': 'auto',
    retry: 'auto',
    execution: 'render',
    theme: 'light',
    language: 'auto',
    callback: gave,
    'error-callback': () => fail(false),
    'expired-callback': () => {
      held = null;
    },
    'unsupported-callback': () => fail(true),
    'before-interactive-callback': () => {
      asking = true;
      for (const waiter of waiters) stopTimer(waiter);
    },
    'after-interactive-callback': () => {
      asking = false;
      for (const waiter of waiters) if (waiter.timer === null) startTimer(waiter);
    },
  });
});

onBeforeUnmount(() => {
  unmounted = true;
  resizes?.disconnect();
  if (turnstile && widgetId !== undefined) turnstile.remove(widgetId);
  fail(true);
});
</script>

<template>
  <div
    v-if="siteKey"
    ref="box"
    class="human-check"
    :class="{ 'human-check--drawn': drawn }"
    data-testid="human-check"
  />
</template>

<style scoped>
.human-check {
  width: 100%;
}

.human-check--drawn {
  margin-bottom: var(--space-3);
}
</style>
