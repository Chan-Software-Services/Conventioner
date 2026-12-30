<script setup lang="ts">
import { useCopyAddress } from '@/utils/useCopyAddress';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import { useRoute, useRouter } from 'vue-router';
import type { Market, PreconditionResult } from '@/assets/types/datatypes';
import { IntakeMode, MarketPhase } from '@/assets/types/datatypes';
import { api, getApiErrorMessage } from '@/utils/api';
import { useMarketStore } from '@/stores/market';
import BlockerPanel from '@/components/BlockerPanel.vue';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import ScrollBox from '@/components/ScrollBox.vue';
import AppDialog from '@/components/AppDialog.vue';
import OpenApplicationsDialog from '@/components/market/OpenApplicationsDialog.vue';
import { isHere, marketPagePath, marketPath, resolutionPath, vendorPagePath } from '@/utils/market';
import {
  blockersFor,
  firstInTheWay,
  forwardFrom,
  intakeModeOf,
  landingPage,
  movesOf,
  nextStep,
  pathPhaseLabel,
  pathTransitionLabel,
  serverTakesRemedy,
  spineFor,
  stageActions,
  type StageAction,
} from '@/utils/marketGuide';
import { OFF_SPINE_PHASES, transitionDirection, transitionNeedsConfirmation } from '@/utils/phase';
import { sharesVendorPage } from '@/utils/vendorPage';

const props = defineProps<{
  market: Market | null;
  beforeTransition?: () => Promise<string | null | void> | string | null | void;
  refuseMove?: () => string | null;
}>();

const marketStore = useMarketStore();
const router = useRouter();

const currentPhase = computed(() => props.market?.phase ?? MarketPhase.Draft);

const spine = computed(() => spineFor(currentPhase.value));

const currentIndex = computed(() => spine.value.indexOf(currentPhase.value));

const isArchived = computed(() => currentPhase.value === MarketPhase.Archived);

const reached = computed(() => new Set(props.market?.phasesReached ?? []));
const recordComplete = computed(() => props.market?.phaseRecordComplete === true);

const ran = computed(
  () => currentPhase.value === MarketPhase.MarketDays || reached.value.has(MarketPhase.MarketDays),
);

const frozenAtIndex = computed(() => {
  let furthest = 0;
  spine.value.forEach((phase, index) => {
    if (phase !== MarketPhase.Archived && reached.value.has(phase)) furthest = index;
  });
  return furthest;
});

const frozenNote = computed(() => {
  if (!isArchived.value) return '';
  const has = (...phases: MarketPhase[]) => phases.some((phase) => reached.value.has(phase));
  const whole = recordComplete.value;
  if (has(MarketPhase.MarketDays)) return 'It was published and ran its market days.';
  if (has(MarketPhase.Assignment, MarketPhase.Offers)) {
    return whole
      ? 'Its tables were allocated but it was never published, so it never ran its market days.'
      : 'Its tables were allocated.';
  }
  if (has(MarketPhase.Applications)) {
    return whole ? 'It opened applications but never allocated tables.' : 'It opened applications.';
  }
  return whole ? 'It was abandoned before it opened applications.' : '';
});

function stepState(index: number): 'done' | 'current' | 'todo' | 'frozen' {
  if (isArchived.value) {
    if (spine.value[index] === MarketPhase.Archived) return 'current';
    if (index <= frozenAtIndex.value) return 'done';
    return recordComplete.value ? 'frozen' : 'todo';
  }
  if (index < currentIndex.value) return 'done';
  if (index === currentIndex.value) return 'current';
  return 'todo';
}

const addresses = computed(() => {
  const slug = props.market?.slug;
  if (!props.market || !slug || !sharesVendorPage(props.market)) return [];
  const origin = window.location.origin;
  return [
    { id: 'market-page', label: 'Market page', url: `${origin}${marketPagePath(slug)}` },
    { id: 'vendor-page', label: 'Vendor page', url: `${origin}${vendorPagePath(slug)}` },
  ];
});

const onAPhone = useMediaQuery('(width <= 640px)');

const chips = computed(() => (onAPhone.value ? [] : addresses.value));

const menuAddresses = computed(() => (onAPhone.value ? addresses.value : []));

function shown(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

const { copied: copiedUrl, copy: copyUrl } = useCopyAddress();

const path = computed(() => intakeModeOf(props.market));

function phaseLabel(phase: string): string {
  return pathPhaseLabel(phase, path.value);
}

function transitionLabel(toPhase: string): string {
  return pathTransitionLabel(currentPhase.value, toPhase, path.value);
}

function firstBlocker(toPhase: string): PreconditionResult | null {
  return props.market ? (blockersFor(props.market, toPhase)[0] ?? null) : null;
}

const step = computed(() => (props.market ? nextStep(props.market) : null));
const route = useRoute();
function elsewhere(relative: string | null | undefined): string | null {
  if (!props.market || !relative) return null;
  const link = resolutionPath(props.market.id, relative);
  return isHere(link, route) ? null : link;
}

const stepLink = computed(() =>
  mayTake(props.market, step.value?.action) ? elsewhere(step.value?.page) : null,
);

const availableTransitions = computed(() =>
  props.market && mayTake(props.market, MarketAction.MovePhase)
    ? movesOf(props.market).filter((to) => !OFF_SPINE_PHASES.includes(to))
    : [],
);

const forwardTransition = computed(() => {
  const forward = props.market ? forwardFrom(props.market) : null;
  return forward && availableTransitions.value.includes(forward) ? forward : null;
});

const fix = computed(() => {
  const blocker = props.market ? firstInTheWay(props.market, forwardTransition.value) : null;
  const to =
    mayTake(props.market, blocker?.resolutionAction) && serverTakesRemedy(props.market, blocker)
      ? elsewhere(blocker?.resolutionLink)
      : null;
  return blocker?.resolutionLabel && to ? { label: blocker.resolutionLabel, to } : null;
});

const MENU_ORDER: Record<string, number> = { back: 0, forward: 1, aside: 2, end: 3 };
const otherTransitions = computed(() =>
  availableTransitions.value
    .filter((to) => to !== forwardTransition.value)
    .sort((a, b) => MENU_ORDER[directionOf(a)] - MENU_ORDER[directionOf(b)]),
);

const actions = computed(() => stageActions(props.market));

const hasMenu = computed(
  () => !!(otherTransitions.value.length || actions.value.length || menuAddresses.value.length),
);

const menuOpen = ref(false);
const menuButton = ref<HTMLButtonElement | null>(null);
const menuList = ref<HTMLElement | null>(null);

function closeMenu(returnFocus: boolean) {
  menuOpen.value = false;
  if (returnFocus) void nextTick(() => menuButton.value?.focus());
}
useEscapeToClose(menuOpen, () => closeMenu(true));

function menuItems(): HTMLElement[] {
  return Array.from(menuList.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
}

watch(menuOpen, (open) => {
  if (open) void nextTick(() => menuItems()[0]?.focus());
});

function onMenuKey(event: KeyboardEvent) {
  const items = menuItems();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const to =
    event.key === 'ArrowDown'
      ? (at + 1) % items.length
      : event.key === 'ArrowUp'
        ? (at + last) % items.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
  if (event.key === 'Tab') {
    closeMenu(false);
    return;
  }
  if (to === null) return;
  event.preventDefault();
  items[to]?.focus();
}

function onPointerDown(event: PointerEvent) {
  const menu = menuButton.value?.parentElement;
  if (menu && !menu.contains(event.target as Node)) closeMenu(false);
}
watch(menuOpen, (open) => {
  if (open) document.addEventListener('pointerdown', onPointerDown);
  else document.removeEventListener('pointerdown', onPointerDown);
});
onUnmounted(() => document.removeEventListener('pointerdown', onPointerDown));

function directionOf(toPhase: string): string {
  return transitionDirection(currentPhase.value, toPhase, spine.value);
}

const showingArchiveConfirm = ref(false);
const showingPublishConfirm = ref(false);
const showingBackToReview = ref(false);
function isBackToReview(toPhase: string): boolean {
  return currentPhase.value === MarketPhase.Assignment && toPhase === MarketPhase.Applications;
}
const showingOpenApplications = ref(false);
const offersReviewers = computed(
  () =>
    currentPhase.value === MarketPhase.Draft &&
    path.value === IntakeMode.Form &&
    mayTake(props.market, MarketAction.ChooseReviewers),
);

const pendingPhase = ref('');
const transitionError = ref('');
const transitionBlockers = ref<PreconditionResult[]>([]);
const transitioning = ref(false);

async function doTransition(toPhase: string): Promise<boolean> {
  if (!props.market) return false;
  transitioning.value = true;
  transitionError.value = '';
  transitionBlockers.value = [];

  try {
    const refusal = props.refuseMove?.() ?? (await props.beforeTransition?.());
    if (typeof refusal === 'string') {
      transitionError.value = refusal;
      return false;
    }
    await api.post(`/markets/${encodeURIComponent(props.market.id)}/transition`, { toPhase });
    await marketStore.refresh();
  } catch (err: unknown) {
    const response =
      err && typeof err === 'object' && 'response' in err
        ? (
            err as {
              response?: {
                status?: number;
                data?: { error?: string; blockers?: PreconditionResult[] };
              };
            }
          ).response
        : undefined;

    if (response?.status === 409 && response.data?.blockers) {
      transitionBlockers.value = response.data.blockers;
      await marketStore.refresh();
    } else {
      transitionError.value = getApiErrorMessage(err, 'The market did not move to the next phase.');
    }
    return false;
  } finally {
    transitioning.value = false;
  }
  const moved = marketStore.market ?? props.market;
  await router.push(
    marketPath(props.market.id, landingPage(toPhase, moved.allocation, path.value)),
  );
  return true;
}

async function handleAction(action: StageAction) {
  if (!props.market) return;
  if (menuOpen.value) menuButton.value?.focus();
  menuOpen.value = false;
  if (action.id === 'redo-import') {
    await router.push(marketPath(props.market.id, 'import'));
    return;
  }
  transitioning.value = true;
  transitionError.value = '';
  transitionBlockers.value = [];
  try {
    await api.post(`/markets/${encodeURIComponent(props.market.id)}/applications-stopped`, {
      stopped: action.id === 'stop-applications',
    });
    await marketStore.refresh();
  } catch (err: unknown) {
    transitionError.value = getApiErrorMessage(
      err,
      'Could not change whether this market takes applications.',
    );
  } finally {
    transitioning.value = false;
  }
}

function handleTransitionClick(toPhase: string) {
  if (menuOpen.value) menuButton.value?.focus();
  menuOpen.value = false;
  const refused = props.refuseMove?.() ?? null;
  if (refused !== null) {
    transitionError.value = refused;
    transitionBlockers.value = [];
    return;
  }
  if (toPhase === MarketPhase.Applications && offersReviewers.value) {
    showingOpenApplications.value = true;
    return;
  }
  if (isBackToReview(toPhase)) {
    pendingPhase.value = toPhase;
    showingBackToReview.value = true;
    return;
  }
  if (!transitionNeedsConfirmation(toPhase)) {
    doTransition(toPhase);
    return;
  }
  pendingPhase.value = toPhase;
  if (toPhase === MarketPhase.Archived) showingArchiveConfirm.value = true;
  else showingPublishConfirm.value = true;
}

function confirmPending() {
  showingPublishConfirm.value = false;
  showingArchiveConfirm.value = false;
  showingBackToReview.value = false;
  doTransition(pendingPhase.value);
}

async function openApplications(wrote: boolean) {
  showingOpenApplications.value = false;
  const moved = await doTransition(MarketPhase.Applications);
  if (!moved && wrote && !transitionBlockers.value.length) await marketStore.refresh();
}

function cancelPending() {
  showingPublishConfirm.value = false;
  showingArchiveConfirm.value = false;
  showingBackToReview.value = false;
  pendingPhase.value = '';
}
</script>

<template>
  <div v-if="market" class="phase-rail" data-testid="phase-rail">
    <div class="phase-rail-row">
      <ScrollBox class="phase-spine-box" axis="x" label="Phases" testid="phase-rail-spine">
        <ol class="phase-spine" aria-label="Phases" data-testid="phase-spine">
          <li
            v-for="(phase, index) in spine"
            :key="phase"
            class="phase-step"
            :class="`phase-step--${stepState(index)}`"
            :data-phase="phase"
            :data-state="stepState(index)"
            :data-testid="stepState(index) === 'current' ? 'phase-rail-current' : 'phase-rail-step'"
            :aria-current="stepState(index) === 'current' ? 'step' : undefined"
            :data-keep-in-sight="stepState(index) === 'current' ? '' : undefined"
          >
            <span class="phase-step-dot" data-testid="phase-step-dot" aria-hidden="true"></span>
            <span class="phase-step-label">{{ phaseLabel(phase) }}</span>
          </li>
        </ol>
      </ScrollBox>

      <div
        class="phase-rail-end"
        :class="{
          'phase-rail-end--addresses': chips.length,
          'phase-rail-end--both': chips.length > 1,
        }"
      >
        <div
          v-for="address in chips"
          :key="address.id"
          class="url-chip"
          :data-testid="`phase-rail-${address.id}`"
        >
          <span class="url-chip-label">{{ address.label }}</span>
          <a
            class="url-chip-url"
            :data-testid="`phase-rail-${address.id}-link`"
            :href="address.url"
            :title="address.url"
            target="_blank"
            rel="noopener"
            >{{ shown(address.url) }}</a
          >
          <button
            type="button"
            class="url-chip-copy"
            :data-testid="`phase-rail-${address.id}-copy`"
            @click="copyUrl(address.url)"
          >
            {{ copiedUrl === address.url ? 'Copied' : 'Copy' }}
          </button>
        </div>

        <div class="phase-rail-actions">
          <RouterLink
            v-if="fix"
            :to="fix.to"
            class="btn btn--primary rail-button--forward"
            data-forward
            data-testid="phase-rail-fix"
            >{{ fix.label }}</RouterLink
          >
          <div v-if="forwardTransition || hasMenu" class="phase-rail-tail">
            <button
              v-if="forwardTransition"
              type="button"
              class="btn"
              :class="fix ? 'btn--secondary' : 'btn--primary rail-button--forward'"
              :data-forward="fix ? undefined : ''"
              :disabled="transitioning || !!firstBlocker(forwardTransition)"
              :aria-describedby="firstBlocker(forwardTransition) ? 'phase-rail-next' : undefined"
              :data-testid="`phase-transition-${forwardTransition}`"
              @click="handleTransitionClick(forwardTransition)"
            >
              {{ transitionLabel(forwardTransition) }}
            </button>

            <div v-if="hasMenu" class="rail-menu">
              <button
                id="phase-rail-menu-button"
                ref="menuButton"
                type="button"
                class="btn btn--secondary"
                aria-haspopup="menu"
                aria-controls="phase-rail-menu"
                :aria-expanded="menuOpen"
                data-testid="phase-rail-menu-button"
                @click="menuOpen = !menuOpen"
              >
                More…
              </button>
              <div
                v-if="menuOpen"
                id="phase-rail-menu"
                ref="menuList"
                class="rail-menu-list"
                role="menu"
                aria-labelledby="phase-rail-menu-button"
                data-testid="phase-rail-menu"
                @keydown="onMenuKey"
              >
                <button
                  v-for="action in actions"
                  :key="action.id"
                  type="button"
                  role="menuitem"
                  tabindex="-1"
                  class="rail-menu-item"
                  :aria-disabled="transitioning"
                  :data-testid="`phase-rail-action-${action.id}`"
                  @click="!transitioning && handleAction(action)"
                >
                  {{ action.label }}
                </button>
                <div
                  v-for="address in menuAddresses"
                  :key="address.id"
                  class="rail-menu-address"
                  role="none"
                  :data-testid="`phase-rail-${address.id}`"
                >
                  <a
                    role="menuitem"
                    tabindex="-1"
                    class="rail-menu-item rail-menu-address-link"
                    :data-testid="`phase-rail-${address.id}-link`"
                    :href="address.url"
                    :title="address.url"
                    target="_blank"
                    rel="noopener"
                    >{{ address.label }}</a
                  >
                  <button
                    type="button"
                    role="menuitem"
                    tabindex="-1"
                    class="rail-menu-item rail-menu-address-copy"
                    :data-testid="`phase-rail-${address.id}-copy`"
                    @click="copyUrl(address.url)"
                  >
                    {{ copiedUrl === address.url ? 'Copied' : 'Copy'
                    }}<span class="visually-hidden">{{
                      ` ${address.label.toLowerCase()} address`
                    }}</span>
                  </button>
                </div>
                <button
                  v-for="toPhase in otherTransitions"
                  :key="toPhase"
                  type="button"
                  role="menuitem"
                  tabindex="-1"
                  class="rail-menu-item"
                  :class="{ 'rail-menu-item--back': directionOf(toPhase) === 'back' }"
                  :aria-disabled="transitioning || !!firstBlocker(toPhase)"
                  :data-direction="directionOf(toPhase)"
                  :data-testid="`phase-transition-${toPhase}`"
                  @click="
                    !firstBlocker(toPhase) && !transitioning && handleTransitionClick(toPhase)
                  "
                >
                  {{ transitionLabel(toPhase) }}
                  <span
                    v-if="firstBlocker(toPhase)"
                    class="rail-menu-item-reason"
                    data-testid="phase-transition-reason"
                    >{{ firstBlocker(toPhase)!.message }}</span
                  >
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <p
      v-if="step && !isArchived"
      id="phase-rail-next"
      class="phase-rail-next"
      :class="{ 'phase-rail-next--blocked': step.blocker }"
      data-testid="phase-rail-next"
    >
      {{ step.text }}
      <RouterLink
        v-if="stepLink && !fix"
        :to="stepLink"
        class="phase-rail-next-link"
        data-testid="phase-rail-next-link"
        >{{ step.blocker?.resolutionLabel ?? 'Go there' }}</RouterLink
      >
    </p>

    <p v-if="isArchived" class="phase-rail-frozen" data-testid="phase-rail-frozen">
      <strong>This market is archived.</strong> {{ frozenNote }}
    </p>

    <p v-if="transitionError" class="phase-rail-error" data-testid="phase-rail-error">
      {{ transitionError }}
    </p>

    <BlockerPanel
      v-if="transitionBlockers.length"
      :blockers="transitionBlockers"
      :market="market"
      data-testid="phase-rail-blockers"
    />
  </div>

  <Teleport to="body">
    <OpenApplicationsDialog
      :open="showingOpenApplications"
      :market="market"
      :moving="transitioning"
      @close="showingOpenApplications = false"
      @chosen="openApplications"
    />

    <AppDialog
      :open="showingPublishConfirm"
      title="Publish market?"
      testid="sweep-confirm"
      confirm-label="Publish market"
      :confirm-disabled="transitioning"
      @close="cancelPending"
      @submit="confirmPending"
    >
      <p class="rail-confirm-text">
        Publishing opens the market's days: you check vendors in and out on Attendance. Vendors
        check themselves in and out on their vendor page only once you turn on "Vendors check
        themselves in and out", on the door code's screen. The tables they see are the ones you have
        now.
      </p>
      <p class="rail-confirm-text">A published market cannot be returned to an earlier phase.</p>
    </AppDialog>

    <AppDialog
      :open="showingBackToReview"
      title="Back to review?"
      testid="back-to-review-confirm"
      confirm-label="Back to review"
      :confirm-disabled="transitioning"
      @close="cancelPending"
      @submit="confirmPending"
    >
      <p class="rail-confirm-text">
        The review opens again: verdicts can be given and changed, and the automatic rejections can
        change.
      </p>
      <p class="rail-confirm-text">
        The tables you allocated are kept, but they no longer count. Once every application is
        decided, begin assignment and allocate tables again before you publish results.
      </p>
      <p class="rail-confirm-text">
        A seat you placed by hand stays, even for a vendor you then reject. Free it on Assignments.
      </p>
      <p v-if="path === IntakeMode.Form" class="rail-confirm-text">
        Applications stay closed. To take new ones, choose Take applications again under More…
      </p>
    </AppDialog>

    <AppDialog
      :open="showingArchiveConfirm"
      title="Archive this market?"
      testid="archive-confirm"
      confirm-label="Archive"
      destructive
      :confirm-disabled="transitioning"
      @close="cancelPending"
      @submit="confirmPending"
    >
      <p class="rail-confirm-text">
        Archiving is permanent. Once archived, a market cannot be returned to an active phase. This
        action cannot be undone.
      </p>
      <p v-if="ran" class="rail-confirm-text" data-testid="archive-confirm-check-in">
        Its vendor page stays up as a record: vendors can still read where they sat and when they
        came, but nobody can check in.
      </p>
    </AppDialog>
  </Teleport>
</template>

<style scoped>
.phase-rail {
  width: 100%;
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--look-ground-line);
  background: var(--look-ground);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  container: phase-rail / inline-size;
}

.phase-rail-row {
  display: flex;
  align-items: center;
  gap: var(--space-3) var(--space-6);
  flex-wrap: wrap;
}

.phase-spine-box {
  flex: 0 0 auto;
  --scroll-box-overflow: visible;
}

.phase-spine {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  list-style: none;
  margin: 0;
  padding: 0;
}

@media (width <= 640px) {
  .market-fits-a-phone .phase-rail {
    padding: var(--space-2) var(--space-4);
  }

  .phase-spine-box {
    flex: 1 1 100%;
    --scroll-box-overflow: inherit;
  }

  .phase-step {
    flex-shrink: 0;
  }

  .phase-step--current:first-child {
    padding-inline-start: var(--space-1);
  }
}

.phase-step {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-hairline) var(--space-2) var(--space-hairline) 0;
  font-size: var(--text-xs);
  white-space: nowrap;
  color: var(--look-ground-quiet);
}

.phase-step + .phase-step {
  border-left: 1px solid var(--mm-border);
  padding-left: var(--space-2);
}

.phase-step-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid var(--mm-border);
  background: var(--mm-white);
  flex: 0 0 auto;
}

.phase-step--done {
  color: var(--mm-black);
}

.phase-step--done .phase-step-dot {
  background: var(--brand-fill);
  border-color: var(--brand-line);
}

.phase-step--current {
  color: var(--brand-words);
  font-family: var(--font-display);
}

.phase-step--current {
  gap: var(--space-2);
}

.phase-step--current .phase-step-dot {
  background: var(--brand-fill);
  border-color: var(--brand-line);
  outline: 2px solid var(--mm-black);
  outline-offset: 2px;
}

.phase-step--frozen {
  text-decoration: line-through;
  color: var(--look-ground-quiet);
}

.phase-rail-end {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  flex: 0 0 auto;
  min-width: min-content;
  margin-left: auto;
}

.phase-rail-end--addresses {
  flex: 1 1 34rem;
}

.phase-rail-end--both {
  flex-basis: auto;
  flex-wrap: wrap;
}

@media (width > 640px) {
  .phase-rail-end--both .url-chip {
    flex: 1 1 18rem;
    max-width: max-content;
  }

  @container phase-rail (width < 45rem) {
    .phase-rail-end--both {
      row-gap: var(--space-2);
    }

    .phase-rail-end--both .url-chip {
      flex-basis: calc(50% + var(--space-6));
      max-width: none;
      min-height: var(--control-height);
    }
  }
}

.url-chip {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-hairline) var(--space-1) var(--space-hairline) var(--space-2);
  align-self: stretch;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  font-size: var(--text-xs);
  flex: 0 1 auto;
  min-width: 18rem;
}

@media (width <= 640px) {
  .phase-rail-end {
    flex: 1 1 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 0;
  }
}

.url-chip-label {
  color: var(--mm-text-muted);
  white-space: nowrap;
  flex: none;
}

.url-chip-url {
  color: var(--mm-text-link);
  min-width: 0;
  line-height: var(--target-min);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  overflow: hidden;
  word-break: break-all;
}

.url-chip-copy {
  flex: none;
  margin-left: auto;
  min-width: var(--target-min);
  min-height: var(--target-min);
  border: 1px solid var(--mm-border);
  background: var(--mm-white);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
  font: inherit;
  color: var(--mm-black);
  cursor: pointer;
  white-space: nowrap;
}

.url-chip-copy:hover {
  border-color: var(--mark);
}

.phase-rail-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  margin-left: auto;
}

@media (width <= 640px) {
  .phase-rail-actions {
    display: contents;
  }
}

.phase-rail-tail {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.rail-menu-item[aria-disabled='true'],
.rail-menu-item[aria-disabled='true']:hover {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  cursor: not-allowed;
}

.rail-menu {
  position: relative;
}

.rail-menu-list {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  min-width: 220px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.rail-menu-item {
  min-height: var(--target-min);
  border: none;
  background: var(--mm-white);
  padding: var(--space-2) var(--space-3);
  text-align: left;
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
  white-space: nowrap;
}

.rail-menu-item:hover {
  background: var(--mm-beige);
}

.rail-menu-address {
  display: flex;
  align-items: stretch;
  justify-content: space-between;
}

.rail-menu-address-link {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  color: var(--mm-text-link);
}

a.rail-menu-address-link:focus-visible {
  box-shadow: var(--focus-halo-inset);
}

.rail-menu-address-copy {
  flex: none;
  min-width: var(--target-min);
}

.rail-menu-item--back::before {
  content: '← ';
  color: var(--mm-text-muted);
}

.phase-rail-frozen {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-black);
}

.phase-rail-next {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-black);
}

.phase-rail-next-link {
  margin-left: var(--space-2);
  color: var(--mm-text-link);
  font-weight: 600;
}

@media (width <= 640px) {
  .phase-rail-next-link {
    display: flex;
    align-items: center;
    width: fit-content;
    min-height: var(--target-min);
    margin-left: 0;
  }
}

.rail-menu-item[aria-disabled='true'] {
  white-space: normal;
  max-width: 24rem;
}

.rail-menu-item[aria-disabled='true']::before,
.rail-menu-item-reason {
  color: var(--mm-text-muted-on-beige);
}

.rail-menu-item-reason {
  display: block;
  margin-top: var(--space-hairline);
  font-size: var(--text-xs);
}

.phase-rail-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.rail-confirm-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
