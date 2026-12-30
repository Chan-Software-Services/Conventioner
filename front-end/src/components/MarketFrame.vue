<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import MarketArrival from '@/components/MarketArrival.vue';
import MarketBar from '@/components/MarketBar.vue';
import MarketPages from '@/components/MarketPages.vue';
import PhaseRail from '@/components/PhaseRail.vue';
import { useMarketStore } from '@/stores/market';
import { marketShown } from '@/utils/currentPlace';
import { fitsAPhone } from '@/utils/fitsAPhone';
import { tabNote } from '@/utils/marketGuide';
import { MARKET_PAGES, pageOfRoute, tabOf, type MarketPage } from '@/utils/marketPage';

const props = defineProps<{
  market: Market | null;
  beforeTransition?: () => Promise<string | null | void> | string | null | void;
  refuseMove?: () => string | null;
}>();

const emit = defineEmits<{ retry: [] }>();

const store = useMarketStore();
const { status, rereadFailed } = storeToRefs(store);

const route = useRoute();
const note = computed(() => {
  const where = pageOfRoute(route.name, route.params);
  if (!props.market || !where || !MARKET_PAGES.includes(where as MarketPage)) return null;
  return tabNote(props.market, tabOf(where));
});

const readOnlyNote = computed(() =>
  props.market && props.market.phase !== MarketPhase.Archived && !note.value
    ? (props.market.readOnlyReason ?? null)
    : null,
);

const onAPhoneLayout = computed(() => fitsAPhone(route));

const thisFrame = Symbol('market frame');
const marketHere = computed(() => {
  const id = route.params.marketId;
  return typeof id === 'string' ? id : null;
});
const marketRead = computed(() => (props.market?.id === marketHere.value ? props.market : null));
const nameHere = computed(() => marketRead.value?.name ?? null);
const logoHere = computed(() => {
  const look = marketRead.value?.organizationLook;
  return look?.logoVersion
    ? { organizationName: look.organizationName, version: look.logoVersion }
    : null;
});
const readHasEnded = computed(
  () => !props.market && (status.value === 'missing' || status.value === 'failed'),
);
watch(
  [marketHere, nameHere, logoHere, readHasEnded],
  ([marketId, name, logo, ended]) =>
    marketShown(thisFrame, marketId === null || ended ? null : { marketId, name, logo }),
  { immediate: true },
);
onBeforeUnmount(() => marketShown(thisFrame, null));

function retry(): void {
  void store.refresh();
  emit('retry');
}

const card = ref<HTMLElement | null>(null);
const frame = ref<HTMLElement | null>(null);
const bar = ref<InstanceType<typeof MarketBar> | null>(null);
const barEl = computed(() => (bar.value?.$el as HTMLElement | undefined) ?? null);
let observer: ResizeObserver | null = null;
function heightOf(el: HTMLElement | null | undefined): number {
  return el?.getBoundingClientRect().height ?? 0;
}
function measure(): void {
  const pinned = heightOf(frame.value) || heightOf(barEl.value);
  card.value?.style.setProperty('--market-frame-h', `${pinned}px`);
}
onMounted(() => {
  if (!frame.value || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(measure);
  observer.observe(frame.value);
  if (barEl.value) observer.observe(barEl.value);
});
watch(barEl, (el, was) => {
  if (!observer) return;
  if (was) observer.unobserve(was);
  if (el) observer.observe(el);
  measure();
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div class="market-frame-page" :class="{ 'market-fits-a-phone': onAPhoneLayout }">
    <div ref="card" class="market-frame-card" data-testid="market-frame-card">
      <div ref="frame" class="market-frame" data-testid="market-frame">
        <MarketBar
          v-if="market || status === 'loading' || status === 'empty'"
          ref="bar"
          :market="market"
        />
        <template v-if="market">
          <PhaseRail
            :market="market"
            :beforeTransition="beforeTransition"
            :refuseMove="refuseMove"
          />
          <MarketPages :market="market" />
          <slot name="pinned" />
        </template>
      </div>
      <div
        v-if="market && rereadFailed"
        class="market-reread-failed"
        role="alert"
        data-testid="market-reread-failed"
      >
        <p>Could not update the market. It is shown as it was last read.</p>
        <button
          type="button"
          class="btn btn--secondary btn--compact"
          data-testid="market-reread-retry"
          @click="retry"
        >
          Try again
        </button>
      </div>
      <p v-if="market && note" class="market-tab-note" data-testid="market-tab-note">
        {{ note }}
      </p>
      <template v-else-if="market">
        <p v-if="readOnlyNote" class="note market-read-only" data-testid="market-read-only">
          {{ readOnlyNote }}
        </p>
        <slot />
      </template>
      <MarketArrival v-else :status="status" @retry="retry" />
    </div>
  </div>
</template>

<style scoped>
.market-frame-page {
  width: 100%;
  padding: 0 var(--space-4) var(--space-4);
}

.market-frame-card {
  width: 100%;
  max-width: var(--workspace-max);
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  background-color: var(--mm-white);
  box-shadow: var(--shadow-card);
  border-radius: 0 0 var(--radius-card) var(--radius-card);
  min-height: calc(100vh - var(--banner-h) - var(--space-4));
}

.market-tab-note {
  margin: 0;
  padding: var(--space-8) var(--space-6);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.market-read-only,
.market-reread-failed {
  margin: var(--space-6) var(--space-6) 0;
}

@media (width <= 640px) {
  .market-fits-a-phone .market-read-only,
  .market-fits-a-phone .market-reread-failed {
    margin: var(--space-4) var(--space-4) 0;
  }

  .market-fits-a-phone .market-tab-note {
    padding-inline: var(--space-4);
  }
}

.market-reread-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.market-reread-failed p {
  margin: 0;
}

.market-frame {
  position: sticky;
  top: var(--banner-h);
  z-index: 20;
  background-color: var(--mm-white);
}

@media (width <= 1023px) {
  .market-frame {
    display: contents;
  }

  .market-frame > .market-bar {
    position: sticky;
    top: var(--banner-h);
    z-index: 21;
  }
}
</style>
