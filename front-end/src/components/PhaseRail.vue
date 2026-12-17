<script setup lang="ts">
/**
 * The market's lifecycle, as a band below its header (`E10/F01`).
 *
 * This replaces `PhaseControlPanel`, which floated above the card as a strip of coloured pills
 * with an invisible "Current Phase:" label beside them, and drew every transition as an advance -
 * including `Reopen for editing`, the one unambiguously backwards edge in the machine.
 *
 * Three parts:
 *
 * - **The spine.** The lifecycle in order, derived from `VALID_TRANSITIONS` rather than listed
 *   beside it, with the market's position marked and completed stages filled.
 * - **The actions.** One prominent forward action; back and destructive edges behind a menu.
 *   Which is which is read off the spine, not special-cased per phase.
 * - **The market's addresses.** Its market page, for the public, and its vendor page, for its
 *   vendors, each with Copy, from the moment the market has them: nothing in the product used to
 *   tell the organizer its address existed (`E10/F01/S02`, T469). Chips on a desk, rows of More…
 *   on a phone.
 * - **The next step** (E31/F02/S02). One sentence for the market's phase and intake path, from
 *   `utils/marketGuide.ts`, linking to where it is done. A move the server would refuse is drawn
 *   disabled and the sentence is its first blocker, so the rail says no before the click.
 *
 * Sized for 1920x1080, which is the target: the prototype measured the labelled spine against a
 * 69-character check-in URL and found it clean at and above 1440, colliding below. Narrower than
 * that the spine wraps rather than compressing, because labels painting over each other is worse
 * than a rail two lines tall. On a phone the rail scrolls with the page under the pinned bar, and
 * is laid out for one: the spine scrolls sideways, the addresses are rows of More… rather than
 * chips, and the next step's link is a line of its own (T142).
 */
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
  /**
   * Run before any transition is posted, and awaited.
   *
   * Every guard reads the market as the SERVER holds it. The plan editor saves itself on a
   * debounce (E10/F02/S01), so an organizer who types a date and immediately presses Open
   * Applications would be refused by `FormHasFieldsGuard` reading a plan that has not landed yet
   * - blocked by their own unsaved work.
   *
   * A sentence answered stops the move: it is shown as the rail's error and nothing is posted, so
   * the market never moves over work the screen could not save (T271).
   */
  beforeTransition?: () => Promise<string | null | void> | string | null | void;
  /**
   * Asked when a move is pressed, before any dialog opens, and again before `beforeTransition`: a
   * sentence answered stops the move, shown as the rail's error. For what the screen knows at
   * once, without a request (questions not yet saved), so the organizer is never walked through a
   * move's dialog for a move already refused (T271).
   */
  refuseMove?: () => string | null;
}>();

const marketStore = useMarketStore();
const router = useRouter();

const currentPhase = computed(() => props.market?.phase ?? MarketPhase.Draft);

/** The stages this market's rail draws (`spineFor` says why `offers` is usually not one). */
const spine = computed(() => spineFor(currentPhase.value));

const currentIndex = computed(() => spine.value.indexOf(currentPhase.value));

const isArchived = computed(() => currentPhase.value === MarketPhase.Archived);

/**
 * Where this market has been, from the phase history the server keeps (E26/F06/S03).
 *
 * It used to be read off evidence - a stored assignment meant Assignment, a published form meant
 * applications opened - and no evidence told "assigned, then archived" from "published, ran, then
 * archived", so a market that ran was told no check-in page ever went on the air (bug 8).
 */
const reached = computed(() => new Set(props.market?.phasesReached ?? []));
/**
 * Whether a stage missing from `reached` was never reached, or only is not known to have been: a
 * market that predates the record is served what it can prove, and says no more than that.
 */
const recordComplete = computed(() => props.market?.phaseRecordComplete === true);

/** Did it run - so that archiving leaves its vendor page up as the record of where vendors sat? */
const ran = computed(
  () => currentPhase.value === MarketPhase.MarketDays || reached.value.has(MarketPhase.MarketDays),
);

/** An archived market froze at the furthest stage it reached. */
const frozenAtIndex = computed(() => {
  let furthest = 0;
  spine.value.forEach((phase, index) => {
    if (phase !== MarketPhase.Archived && reached.value.has(phase)) furthest = index;
  });
  return furthest;
});

/**
 * What became of an archived market, in words.
 *
 * The prototype settled this: strikethrough alone reads as *stopped*, not as *archived* - a
 * reader cannot tell a deliberately-ended rail from a broken one. Words are the fix and the
 * strikethrough stays as reinforcement. Only a whole record may say what did NOT happen.
 */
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
    // Struck through only when the record says it was never reached; otherwise it is unknown,
    // and striking it would be the guess this replaced.
    return recordComplete.value ? 'frozen' : 'todo';
  }
  if (index < currentIndex.value) return 'done';
  if (index === currentIndex.value) return 'current';
  return 'todo';
}

// ── The market's addresses (ADR 0022, T469) ────────────────────────────────

/**
 * The market's public addresses, each a chip on the rail at a desk or a row of More… on a phone,
 * from the moment it has them: its market page, `/<slug>`, which the organizer shares with the
 * public, then its vendor page,
 * `/<slug>/vendor`, the one address its vendors keep, from applying, or from their results on a
 * Google Form market, to checking in at the door on the last market day (`sharesVendorPage`).
 *
 * Before then both pages answer as a market that does not exist, and a chip would hand the
 * organizer a link to a page that deliberately tells them nothing. Archived, they stay only for a
 * market that ran: its vendor page is then the record of where its vendors sat.
 */
const addresses = computed(() => {
  const slug = props.market?.slug;
  if (!props.market || !slug || !sharesVendorPage(props.market)) return [];
  const origin = window.location.origin;
  return [
    { id: 'market-page', label: 'Market page', url: `${origin}${marketPagePath(slug)}` },
    { id: 'vendor-page', label: 'Vendor page', url: `${origin}${vendorPagePath(slug)}` },
  ];
});

/**
 * The app's phone break (`base.css`), where the addresses leave the rail for its More… menu: two
 * chips took a row of their own under the spine, and Attendance's vendors started a row lower.
 */
const onAPhone = useMediaQuery('(width <= 640px)');

/** The addresses drawn as chips on the rail: a desk's. */
const chips = computed(() => (onAPhone.value ? [] : addresses.value));

/** The addresses drawn in More… instead: a phone's, whose rail has no room for a chip. */
const menuAddresses = computed(() => (onAPhone.value ? addresses.value : []));

/**
 * An address as the chip shows it: without its scheme, which every one of them shares, so the part
 * that names this market is what shows when the chip is too narrow for all of it. The link, its
 * hover text and Copy carry the whole address.
 */
function shown(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/**
 * Which address last confirmed a copy, shared by the rail's chips at a desk and the rows of More…
 * on a phone, so two addresses do not share one "Copied".
 */
const { copied: copiedUrl, copy: copyUrl } = useCopyAddress();

// ── The actions ───────────────────────────────────────────────────────────────

const path = computed(() => intakeModeOf(props.market));

/** A stage as this market's path names it: a CSV market imports its Google Form. */
function phaseLabel(phase: string): string {
  return pathPhaseLabel(phase, path.value);
}

/** A move as this market's path names it, for what the organizer wants to do. */
function transitionLabel(toPhase: string): string {
  return pathTransitionLabel(currentPhase.value, toPhase, path.value);
}

/** What would refuse a move, as the market read served it; the first is the one said. */
function firstBlocker(toPhase: string): PreconditionResult | null {
  return props.market ? (blockersFor(props.market, toPhase)[0] ?? null) : null;
}

/** The rail's sentence: the next step, or why it cannot be taken yet. */
const step = computed(() => (props.market ? nextStep(props.market) : null));
const route = useRoute();
/**
 * A page of this market as an address, unless it is the one the organizer is already on: its path,
 * and the step its query names, as `form?step=review` is Review setup and not Your questions (T206).
 */
function elsewhere(relative: string | null | undefined): string | null {
  if (!props.market || !relative) return null;
  const link = resolutionPath(props.market.id, relative);
  return isHere(link, route) ? null : link;
}

/**
 * Where the step is done, unless that is where the organizer already is, or the work there is not
 * theirs to do (T142): the rail told a Viewer "Pick market dates", a link to a page where every
 * control was disabled. A step that names no action is unanswered, and leads nowhere. The sentence
 * is said either way.
 */
const stepLink = computed(() =>
  mayTake(props.market, step.value?.action) ? elsewhere(step.value?.page) : null,
);

/**
 * The moves this person may make. None when the table's "Move the phase" is not theirs (bug 37,
 * E39/F01/S02): an Editor or a Viewer was offered every move, and each failed with a 403 in small
 * red text under the rail. The rail still says where the market stands.
 */
const availableTransitions = computed(() =>
  props.market && mayTake(props.market, MarketAction.MovePhase)
    ? movesOf(props.market).filter(
        // The moves the server judged. Never into a phase the spine leaves out: nothing can get a
        // market there, so "Send offers" sat in the menu and always refused (E30/F01/S04). A
        // market in one keeps its ways out, which are not into it.
        (to) => !OFF_SPINE_PHASES.includes(to),
      )
    : [],
);

/**
 * The one step onward, when there is one. Everything else goes in the menu. Read from the guide,
 * so a running market whose last day has passed is offered archiving here (E31/F02/S03).
 */
const forwardTransition = computed(() => {
  const forward = props.market ? forwardFrom(props.market) : null;
  return forward && availableTransitions.value.includes(forward) ? forward : null;
});

/**
 * The work the step onward waits on, as the rail's main button (E32/F01/S02): named by the guard
 * that refuses it ("Add a location") and leading to the page that resolves it. Only for someone who
 * may make the move and may take the remedy's action (T142), and not on that page itself, where the
 * work is already in front of them. A reason no one page resolves has no fix to offer, and the
 * sentence says it.
 */
const fix = computed(() => {
  // The move's own first blocker - not the sentence's, which before a run says "run the assignment"
  // in its own words and names no blocker - with the form before Review setup (T260).
  const blocker = props.market ? firstInTheWay(props.market, forwardTransition.value) : null;
  const to =
    mayTake(props.market, blocker?.resolutionAction) && serverTakesRemedy(props.market, blocker)
      ? elsewhere(blocker?.resolutionLink)
      : null;
  return blocker?.resolutionLabel && to ? { label: blocker.resolutionLabel, to } : null;
});

/** The menu's moves, back ones before archiving: the destructive move ends the list. */
const MENU_ORDER: Record<string, number> = { back: 0, forward: 1, aside: 2, end: 3 };
const otherTransitions = computed(() =>
  availableTransitions.value
    .filter((to) => to !== forwardTransition.value)
    .sort((a, b) => MENU_ORDER[directionOf(a)] - MENU_ORDER[directionOf(b)]),
);

/** What the stage offers beside its moves (E38/F04), first in the menu: none is a move. */
const actions = computed(() => stageActions(props.market));

/** Whether there is a menu to open: a phone's addresses are in it, so it opens with no move. */
const hasMenu = computed(
  () => !!(otherTransitions.value.length || actions.value.length || menuAddresses.value.length),
);

/*
 * "More…" is a menu (bug 44): a menu button that opens into its items, whose arrow keys walk them,
 * and whose Escape - or a click anywhere else - closes it and hands focus back. It opened a list of
 * plain buttons that a screen reader announced as nothing in particular, and stayed open until
 * the button was pressed again.
 */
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

/** A press outside the menu closes it, as it would any menu. */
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

// ── Firing one ────────────────────────────────────────────────────────────────

const showingArchiveConfirm = ref(false);
const showingPublishConfirm = ref(false);
/**
 * Back to review asks first (T207), by its edge rather than by `transitionNeedsConfirmation`, which
 * confirms only what cannot be undone: this can be, but it costs the allocation, so the organizer
 * reads what it does before the review reopens.
 */
const showingBackToReview = ref(false);
function isBackToReview(toPhase: string): boolean {
  return currentPhase.value === MarketPhase.Assignment && toPhase === MarketPhase.Applications;
}
/**
 * Opening applications on a market whose vendors apply on its own page offers the reviewers first
 * (E38/F07/S02), to someone who may choose them. A Google Form market's way into the stage is its
 * first import, which offers them there, so its rail is unchanged.
 */
const showingOpenApplications = ref(false);
const offersReviewers = computed(
  () =>
    currentPhase.value === MarketPhase.Draft &&
    path.value === IntakeMode.Form &&
    mayTake(props.market, MarketAction.ChooseReviewers),
);

/**
 * Modal: the page behind goes out of the tab order, not just out of reach of the mouse.
 *
 * One call each rather than one call over both. They are mutually exclusive today, but a single
 * call would only say so in a comment - and its watcher, seeing the same `true` either side of a
 * swap, would not re-run. `useInertBehind` counts its marks, so two live calls cost nothing.
 */
const pendingPhase = ref('');
const transitionError = ref('');
const transitionBlockers = ref<PreconditionResult[]>([]);
const transitioning = ref(false);

/** Answers whether the server made the move. */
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
    // A transition is a write, so the one store re-reads the market (E21/F02). The rail used to
    // fetch its own copy, write it into `localStorage` and hand it to the screen to splice in;
    // every screen shows the market from the store now, so the re-read is all any of them needs.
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
      // The market may have changed since it was read (another organizer's write, say): read it
      // again, or a fix in the panel leads to a page that still shows it as it was, Review setup
      // reading back a decision since undone (T206).
      await marketStore.refresh();
    } else {
      transitionError.value = getApiErrorMessage(err, 'The market did not move to the next phase.');
    }
    return false;
  } finally {
    transitioning.value = false;
  }
  // A move is the next step, so it lands where that step's work is (E32/F01/S01): the guide's page
  // for the phase entered, which the market's own address and the tab's dot already name. Begin
  // Review once left the import's result on screen, and Publish never reached the door. Outside the
  // `try`, so a navigation that goes wrong is never reported as a move that failed.
  //
  // Read off the phase moved to rather than the re-read market's: the move is done once the server
  // answered, and a re-read that failed in transit leaves the store holding the market as it was
  // before it. The allocation can come from either: a move may change whether a run reads as out
  // of date, never whether tables are allocated.
  const moved = marketStore.market ?? props.market;
  await router.push(
    marketPath(props.market.id, landingPage(toPhase, moved.allocation, path.value)),
  );
  return true;
}

/**
 * An action inside the stage. Redo import opens the import, which reads the whole responses file
 * again and leaves the market in Review; stopping or taking applications is a write, so the one
 * store re-reads the market after it.
 */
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
  // A choice closes the menu and hands focus back to its button, as Escape does, and now rather than
  // after the update: the item goes with the menu, and a confirm dialog opened below returns focus
  // to whatever held it as it opened.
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

/**
 * The reviewers are as ticked, so the move goes ahead. One refused after a write leaves them chosen,
 * and the market is read again so the rail and a second try show them.
 */
async function openApplications(wrote: boolean) {
  showingOpenApplications.value = false;
  const moved = await doTransition(MarketPhase.Applications);
  // A refused move has read the market again already.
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
      <!-- On a phone it scrolls sideways inside the rail, and its `ScrollBox` is then a keyboard stop
           named for it, so the phases past the window's edge can be reached (T82). On a desk it
           fits, and is neither a stop nor a region. -->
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
          >
            <span class="phase-step-dot" aria-hidden="true"></span>
            <span class="phase-step-label">{{ phaseLabel(phase) }}</span>
          </li>
        </ol>
      </ScrollBox>

      <!-- The rail's end: at a desk the public addresses and the actions travel together, so a row
           that cannot hold them all gives them a second row of their own rather than leaving a lone
           button beside an empty band (bug 11, claims-and-room 07). On a phone the addresses are
           rows of More…, so the end holds the actions alone. -->
      <div
        class="phase-rail-end"
        :class="{
          'phase-rail-end--addresses': chips.length,
          'phase-rail-end--both': chips.length > 1,
        }"
      >
        <!-- Publishing put a public page on the air and nothing has ever said so (E10/F01/S02). -->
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
          <!-- The move and More… travel together, so More… never stands alone on a phone's row
               where three actions do not fit (T142). -->
          <div v-if="forwardTransition || hasMenu" class="phase-rail-tail">
            <!-- While its fix is offered, the move waits beside it, disabled, as the step
                 after. -->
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
                <!-- A phone's rail has no room for the addresses as chips, so each is a row of
                     the menu: its page as a link, then Copy, both stops of the arrow keys. -->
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
                  :class="`rail-menu-item--${directionOf(toPhase)}`"
                  :aria-disabled="transitioning || !!firstBlocker(toPhase)"
                  :data-direction="directionOf(toPhase)"
                  :data-testid="`phase-transition-${toPhase}`"
                  @click="
                    !firstBlocker(toPhase) && !transitioning && handleTransitionClick(toPhase)
                  "
                >
                  {{ transitionLabel(toPhase) }}
                  <!-- Why not, said in the menu itself: "Reopen for editing" was offered with
                     sixteen applications in and refused only after the click (E31/F02/S01). -->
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

    <!-- The next step, or why it cannot be taken yet (E31/F02/S02). An archived market has the
         frozen note below instead, which says what became of it. -->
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

    <!-- Strikethrough alone reads as "stopped", not as "archived". The words are the signal. -->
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

    <!-- Publishing. It asked "Begin Market Days? No offers are pending", counted from an endpoint
         whose answer is always 0 because offers are out of MVP scope: a dialog answering a
         question the organizer never asked, about a feature the product does not have. -->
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

    <!-- Back to review (T207): what reopening the review costs, said before it does. -->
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

    <!--
      THE ONE IRREVERSIBLE ACTION IN THE PRODUCT, and it has been invisible before: `--mm-text-red`
      was referenced in seven rules and defined nowhere, so this button rendered as white text on a
      white dialog with no border. It wears `btn--destructive` now, which is a token-defined fill
      the contrast contract covers - and `E20/F01/S03` required this dialog to be opened and looked
      at rather than swept.
    -->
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
      <!-- What happens to the one public page a market that ran has (bug 9): said here, before
           it happens, rather than discovered at the door. -->
      <p v-if="ran" class="rail-confirm-text" data-testid="archive-confirm-check-in">
        Its vendor page stays up as a record: vendors can still read where they sat and when they
        came, but nobody can check in.
      </p>
    </AppDialog>
  </Teleport>
</template>

<style scoped>
/* A band inside the card, directly below the market header - not a strip floating above it. */
.phase-rail {
  width: 100%;
  padding: var(--space-3) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
  /* White, not the white this used to be. --mm-green is measured at 4.59 on WHITE; on that
     off-white it rendered 4.43, so the current-phase label failed AA on every market screen -
     a token is only AA on the ground it was measured against (E16/F01/S03). */
  background: var(--mm-white);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  /* Its own width decides how its end lays out between a phone and a desk (below), since the
     routes that lift the desktop floor reach every width between. */
  container: phase-rail / inline-size;
}

.phase-rail-row {
  display: flex;
  align-items: center;
  gap: var(--space-3) var(--space-6);
  /* Wraps rather than compressing the spine, whose labels then paint over each other - which the
     prototype measured at 1366 and below. Two rows beat an unreadable smear; what goes onto the
     second is the rail's end as a whole (below). */
  flex-wrap: wrap;
}

/* Never below its content width: shrinking is what makes labels collide. It fits here, so nothing
   scrolls. */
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

/* A phone (E29/F01): the spine keeps its full width - shrinking is what makes labels collide - and
   scrolls sideways inside the rail rather than widening the page, its `ScrollBox` shading the end
   with more beyond it. The rail takes the phone's gutter
   on a screen that fits a phone (the frame's `market-fits-a-phone`); one that keeps the desktop
   floor keeps the desk's inset, on one line with its page. */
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

  /* The box scrolls here, so it clips what is drawn past its edge: a current first step, a draft's,
     had its ring, 4px outside the dot (below), cut at the left. It is inset by the ring, so the ring
     is whole and its outer edge stands on the rail's line, where a first step's dot does. */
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
  color: var(--mm-text-muted);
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
  background: var(--mm-green);
  border-color: var(--mm-green);
}

.phase-step--current {
  color: var(--mm-green);
  font-family: 'Merge One', sans-serif;
}

/*
 * The ring takes no part in layout (E17/F02/S02).
 *
 * An outline paints OUTSIDE the border box without occupying space, so this 2px ring at 2px of
 * offset ate 4px of the step's 6px gap and left about 2px between the dot and its label. The gap
 * grows by the ring's full extent, on the current step alone - the ordinary steps keep the gap they
 * have, which the walk found no fault with.
 */
.phase-step--current {
  gap: var(--space-2);
}

.phase-step--current .phase-step-dot {
  background: var(--mm-green);
  border-color: var(--mm-green);
  outline: 2px solid var(--mm-black);
  outline-offset: 2px;
}

/* Reinforcement only: the sentence below the rail is what actually says the market is over. */
.phase-step--frozen {
  text-decoration: line-through;
  color: var(--mm-text-muted);
}

/*
 * The addresses and the actions, as one item of the row (bug 11). With only actions it is as wide as
 * they are. With an address it asks for room enough to show a useful part of one beside them, and
 * takes a row of its own where the row has less - so at the workspace width the rail is one row, and
 * below it the second row is designed: addresses at its start, actions at its end. With both
 * addresses it asks for room to show each whole, so it stays beside the spine only where both whole
 * addresses and the actions fit there, and takes the second row for a long address: 34rem fitted
 * beside the spine and squeezed the two into "localhost:5…" (E30/F01/S03).
 */
.phase-rail-end {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  flex: 0 0 auto;
  /* No narrower than the address's floor beside the actions, so a row that cannot hold them moves
     the whole end onto a row of its own. At 0 it stayed beside the spine and its buttons ran out of
     the card: a form market assigning, with Allocate tables, Publish market and More beside the
     application page, lost More off the edge at 1440. */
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

/* Both addresses share the end's row with the actions, each shortening alike to make room and
   never past its floor: as wide as its whole address they took a row each, with More… alone beside
   an empty band at 1920 (T142). Above the phone break only, as is the tablet's rule within it: a
   phone's rail is under 45rem too, but draws no chip (`onAPhone`). */
@media (width > 640px) {
  .phase-rail-end--both .url-chip {
    flex: 1 1 18rem;
    max-width: max-content;
  }

  /* Narrower than both floors, the gaps and More… (about 703px of rail), as the door, Tools and
     the Assignments page are on a tablet, a chip takes a row of its own and More… stands beside the
     second: the two filled the first row and left More… alone on the next (T142). */
  @container phase-rail (width < 45rem) {
    .phase-rail-end--both {
      row-gap: var(--space-2);
    }

    /* As tall as More… beside the second, so the two read as a pair: alone, the first was 5px
       less. */
    .phase-rail-end--both .url-chip {
      flex-basis: calc(50% + var(--space-6));
      max-width: none;
      min-height: var(--control-height);
    }
  }
}

/* A market's address, with Copy: the market page, then the vendor page (E18/F04/S02, T469). */
.url-chip {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  /* Never taller than the buttons beside it, and stretched to theirs: at 4px it was a pixel taller,
     so the rail grew by one whenever an address appeared. */
  padding: var(--space-hairline) var(--space-1) var(--space-hairline) var(--space-2);
  align-self: stretch;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  font-size: var(--text-xs);
  /* The one part of the rail that gives way: its address shortens, and nothing else does - but
     never past the part that names the market (E30/F01/S03). */
  flex: 0 1 auto;
  /* A length, not min(18rem, 100%): a percentage cannot resolve while the rail's end measures its
     own narrowest, so it counted as nothing there and the end stayed beside the spine it could not
     fit beside. A phone, where 18rem may not fit, drops the floor below. */
  min-width: 18rem;
}

/*
 * A phone (T142): the rail's end is one row group under the spine, the actions at its end, and an
 * action that does not fit takes a row of its own rather than shrinking below its content. The
 * addresses are not on it (`onAPhone`): they are rows of More…, since two chips took a row each
 * under the spine and Attendance's vendors started one row lower.
 */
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
  /* A line `--target-min` tall, so the address is a target (WCAG 2.5.8, T79), and no taller than
     the Copy button beside it. */
  line-height: var(--target-min);
  /* One line, ending in an ellipsis where it is cut - but breakable anywhere, so its narrowest is a
     character rather than the whole address. The rail's end measures its own narrowest to decide
     whether it fits beside the spine, and an unbreakable address made it never fit. Anywhere, not
     only where nothing else breaks: a line cut at the slug's last hyphen left a gap before Copy. */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  overflow: hidden;
  word-break: break-all;
}

/* At the chip's end, so a chip wider than its words, an 18rem floor round a short address, leaves
   its room before Copy rather than after it (T260). */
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
  border-color: var(--mm-green);
}

/* Pushed to the end of the row, so the step the market is on and the step it takes next are at
   opposite ends rather than jostling. */
.phase-rail-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  margin-left: auto;
}

/* On a phone each action wraps on its own (the move with More…, below), at the row's end: a draft's
   Pick market dates, Open applications and More… ran 33px past a 390px window on one line, and
   wrapped as one group they left More… alone under two buttons that had room beside the
   application page (T142). */
@media (width <= 640px) {
  .phase-rail-actions {
    display: contents;
  }
}

/* The move and More…, one box that does not break: three actions do not fit a phone's row, and
   wrapping one by one left More… alone on the next (T142). */
.phase-rail-tail {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/*
 * The rail's buttons are the `.btn` primitive (E32/F01/S02); `rail-button--forward` marks the main
 * one and draws nothing. A refused menu move takes the one disabled state `primitives.css` gives
 * `.btn`: the control keeps its place and loses its affordance, on beige with the ink measured for
 * beige.
 */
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

/* A phone's address (`menuAddresses`): its page as a link, which opens it, and Copy at the row's
   end, each a row of the menu as tall as the others. */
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

/* The list clips what is drawn past its edge, which would cut off a halo drawn outside the link's
   row, so the link wears it inside. */
a.rail-menu-address-link:focus-visible {
  box-shadow: var(--focus-halo-inset);
}

.rail-menu-address-copy {
  flex: none;
  min-width: var(--target-min);
}

/* Destructive reads as destructive wherever it appears, and going back does not read as going
   on: `Reopen for editing` was drawn as an advance. */
.rail-menu-item--end {
  color: var(--mm-red);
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

/* The next step, in the same voice as the frozen note: a sentence, not an alert. */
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

/* On a phone the link is a thumb's target, on a line of its own under the sentence (T142): inline it
   was 47x15px. */
@media (width <= 640px) {
  .phase-rail-next-link {
    display: flex;
    align-items: center;
    width: fit-content;
    min-height: var(--target-min);
    margin-left: 0;
  }
}

/* A move the server would refuse stays in the menu, disabled, with the reason under it. */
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

/* The scrim, window, title and buttons belong to `AppDialog` now (E20/F01/S03). The heading's
   colour went with them, and the reason it must not be `--mm-green` went into the shell's own
   title: the product's affirmative colour is the wrong thing to say over "cannot be undone". */
.rail-confirm-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
