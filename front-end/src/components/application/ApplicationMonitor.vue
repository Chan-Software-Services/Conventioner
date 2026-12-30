<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { Application, Market } from '@/assets/types/datatypes';
import { ApplicationStatus } from '@/assets/types/datatypes';
import { fetchMarketApplications, reassignFollowUp } from '@/utils/applicantApi';
import { getApiErrorMessage } from '@/utils/api';
import {
  asksNothingDistinguishing,
  followUps,
  queueCountWord,
  reviewAnswers,
  reviewQueue,
  reviewView,
  reviewed,
} from '@/utils/reviewQueue';
import AppDialog from '@/components/AppDialog.vue';
import FollowUpDialog from '@/components/application/FollowUpDialog.vue';
import ListFrame from '@/components/ListFrame.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import { PEOPLE_CAP, findsPerson, personOption } from '@/utils/personChoice';
import { useReviewHighlights } from '@/utils/reviewHighlights';
import { EMPTY_ESSENTIAL_OPTIONS, TABLE_SHARE_ANSWER_KEY } from '@/utils/essentialFields';
import ReviewHighlights from '@/components/application/ReviewHighlights.vue';
import AnswerUpdateNote from '@/components/AnswerUpdateNote.vue';
import ApplicationAnswers from '@/components/application/ApplicationAnswers.vue';
import { updateOf } from '@/utils/answerUpdates';
import TableShareNotice from '@/components/TableShareNotice.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import VendorNotes from '@/components/VendorNotes.vue';
import { isDecided, statusChip, statusLabel, verdictGiverLine } from '@/utils/verdicts';
import { useVendorNotes } from '@/utils/vendorNotes';
import { leaveQuestion } from '@/utils/useUnsavedWork';
import { useReviewClaims } from '@/utils/reviewClaims';
import {
  dealtElsewhere,
  dealtWarning,
  isChosen,
  myShare,
  othersLeftLine,
  reviewerLine,
} from '@/utils/reviewers';
import { useMarketStore } from '@/stores/market';
import { useVerdictActions, type VerdictOutcome } from '@/utils/verdictActions';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { Refusal, refusalSentence } from '@/utils/useSubmit';
import { useVerdictUndo } from '@/utils/verdictUndo';
import VerdictUndoLine from '@/components/application/VerdictUndoLine.vue';
import { applicantName } from '@/utils/essentialFields';
import { getTimestampDate } from '@/utils/utils';
import type { ReviewViewTools } from '@/components/application/reviewViewTools';

const props = defineProps<{
  market: Market | null;
  visible: boolean;
  named?: string;
  dealt?: number;
}>();

const applications = ref<Application[]>([]);
const loading = ref(false);
const errorMessage = ref('');
const loadError = ref('');
const readAt = ref<number | null>(null);
const refreshing = ref(false);
const refreshError = ref('');
const saving = ref(false);
let deciding: string | null = null;
let heldKey: { undo: true } | { status: ApplicationStatus; on: string } | null = null;
const cursor = ref(0);

const includeFollowUps = ref(false);
const undecided = computed(() => reviewQueue(applications.value, includeFollowUps.value));
const followingUp = computed(() => followUps(applications.value));
const decided = computed(() => reviewed(applications.value));
const givers = computed(
  () => new Map(decided.value.map((app) => [app.id, verdictGiverLine(app)] as const)),
);

const showingReviewed = ref(false);
const reviewedWords = ref('');
const reviewedChange = useDialogSubmit({
  opening: () => showingReviewed.value,
  failure: 'The verdict was not saved.',
  says: 'self',
});
const { sentence: reviewedError } = reviewedChange;
const reviewedButton = ref<HTMLButtonElement>();
const reviewedDialog = ref<InstanceType<typeof AppDialog>>();
const REVIEWED_NOUN = { one: 'application', many: 'applications' };
const reviewedPlaces = shallowRef<Map<string, number> | null>(null);
watch(
  showingReviewed,
  (open) => {
    reviewedPlaces.value = open ? new Map(decided.value.map((app, at) => [app.id, at])) : null;
  },
  { flush: 'sync' },
);
const reviewedRows = computed(() => {
  const places = reviewedPlaces.value;
  if (!places) return decided.value;
  const placeOf = (app: Application) => places.get(app.id) ?? -1;
  return [...decided.value].sort((x, y) => placeOf(x) - placeOf(y));
});
const applicationKey = (app: Application) => app.id;

function findsReviewed(app: Application, words: string): boolean {
  const asked = words.toLowerCase();
  return (
    nameOf(app).toLowerCase().includes(asked) || app.applicantEmail.toLowerCase().includes(asked)
  );
}

function stopShowingReviewed() {
  if (!showingReviewed.value) return;
  showingReviewed.value = false;
  reviewedWords.value = '';
  void nextTick(() => {
    if (document.activeElement === document.body) reviewedButton.value?.focus();
  });
}

const approvedCount = computed(
  () => applications.value.filter((a) => a.review.state === 'approved').length,
);
const rejectedCount = computed(
  () => applications.value.filter((a) => a.review.state === 'rejected').length,
);
const verdictsStillLegible = computed(() => approvedCount.value + rejectedCount.value > 0);

const refusedOn = ref<string | null>(null);
const handedNothing = ref(false);
const handed = ref<string | null>(null);
const handedCard = computed(() =>
  handed.value ? undecided.value.find((a) => a.id === handed.value) : undefined,
);
const current = computed<Application | undefined>(
  () =>
    (refusedOn.value ? applications.value.find((a) => a.id === refusedOn.value) : undefined) ??
    (handedNothing.value && decides.value
      ? undefined
      : ((decides.value ? handedCard.value : undefined) ?? undecided.value[cursor.value])),
);
const marketRef = computed(() => props.market);
const { highlights, error: highlightsError, save: saveHighlights } = useReviewHighlights(marketRef);

const choosingHighlights = ref(false);

function stopChoosingHighlights() {
  choosingHighlights.value = false;
  highlightsError.value = '';
}

const essentialOptions = computed(
  () => props.market?.applicationForm?.essentialOptions ?? EMPTY_ESSENTIAL_OPTIONS,
);

const split = computed(() =>
  current.value
    ? reviewAnswers(current.value, props.market?.applicationForm, highlights.value)
    : { leading: [], rest: [] },
);
const leading = computed(() => split.value.leading);
const rest = computed(() => split.value.rest);

const restOpen = ref(false);
const nothingToJudge = computed(() => asksNothingDistinguishing(props.market?.applicationForm));

const marksHighlights = computed(() => mayTake(props.market, MarketAction.ChangeForm));
const writesNotes = computed(() => mayTake(props.market, MarketAction.WriteVendorNotes));

const decides = computed(
  () => mayTake(props.market, MarketAction.GiveVerdicts) && !props.market?.verdictsSettledReason,
);
const changes = computed(() => decides.value && mayTake(props.market, MarketAction.ChangeVerdicts));
const changeRefusal = computed(() =>
  decides.value && !changes.value ? actionRefusal(props.market, MarketAction.ChangeVerdicts) : null,
);
const decidesCurrent = computed(
  () => decides.value && (changes.value || !current.value || !isDecided(current.value)),
);

const notesMarketId = computed(() => props.market?.id ?? '');
const {
  load: loadNotes,
  entryFor,
  unread: notesUnread,
  writing: noteWriting,
  mayLeave,
} = useVendorNotes(notesMarketId, {
  nameFor: (email) => {
    const app = applications.value.find((a) => a.applicantEmail.toLowerCase() === email);
    return app ? nameOf(app) : null;
  },
  leaves: (to) => reviewView(to.query) !== 'one',
});

const leaving = ref(false);
const awaitingSave = computed(
  () => leaving.value && !!current.value && noteWriting(current.value.applicantEmail).saving,
);
const cardBusy = computed(() => saving.value || awaitingSave.value);

function overWords(act: () => void): void {
  if (leaving.value) return;
  const app = current.value;
  const writing = app && noteWriting(app.applicantEmail);
  if (!writing?.unsaved && !writing?.saving) {
    act();
    return;
  }
  leaving.value = true;
  void mayLeave(app!.applicantEmail).then((may) => {
    leaving.value = false;
    if (may && current.value?.id === app!.id) act();
  });
}

const verdicts = useVerdictActions(
  computed(() => props.market),
  applications,
);
const { me, people, adopt } = verdicts;
const undo = useVerdictUndo(
  computed(() => props.market),
  adopt,
);
const { offered: undoOffered, refusal: undoRefusal, undoing } = undo;
const currentReviewer = computed(() =>
  current.value ? reviewerLine(current.value, me.value, props.market) : null,
);
const currentDealtElsewhere = computed(() =>
  current.value && decidesCurrent.value
    ? dealtElsewhere(current.value, me.value, props.market)
    : null,
);
const sharing = computed(() => decides.value && isChosen(me.value, props.market));
const share = computed(() =>
  sharing.value ? myShare(undecided.value, me.value, props.market) : [],
);
const others = computed(() => undecided.value.filter((app) => !share.value.includes(app)));
const helping = ref(false);
const mineOnly = computed(() => sharing.value && !helping.value);
const walked = computed(() => (mineOnly.value ? share.value : undecided.value));
const anotherToWalk = computed(() => walked.value.some((app) => app.id !== current.value?.id));
const shareDone = computed(
  () => mineOnly.value && handedNothing.value && !share.value.length && others.value.length > 0,
);
const progress = computed(() => {
  const card = current.value;
  if (!undecided.value.length) return null;
  if (!card && mineOnly.value && share.value.length) return `${share.value.length} in your share`;
  if (!card) return `${undecided.value.length} ${queueCountWord(undecided.value)}`;
  const inShare = share.value.findIndex((app) => app.id === card.id);
  if (inShare >= 0) return `${inShare + 1} of ${share.value.length} in your share`;
  const inQueue = undecided.value.findIndex((app) => app.id === card.id);
  const at = inQueue >= 0 ? inQueue : cursor.value;
  return `${at + 1} of ${undecided.value.length} ${queueCountWord(undecided.value)}`;
});

const ownerChoices = computed(() => {
  const owner = current.value?.followUpOwner?.email;
  return owner && !people.value.includes(owner) ? [owner, ...people.value] : people.value;
});
const ownerGroups = computed(() => [{ options: ownerChoices.value.map(personOption) }]);

const handingOn = shallowRef<{ applicationId: string; email: string } | null>(null);
const followedUpBy = computed(() => {
  const app = current.value;
  if (app && handingOn.value?.applicationId === app.id) return handingOn.value.email;
  return app?.followUpOwner?.email ?? '';
});

let dealtSinceRead = false;
const claims = useReviewClaims(
  computed(() => props.market?.id ?? ''),
  { onDealt: () => (dealtSinceRead = true) },
);
const allHeldElsewhere = computed(
  () => handedNothing.value && !shareDone.value && walked.value.length > 0,
);
const holders = computed(() => [
  ...new Set(walked.value.map((app) => app.heldBy?.email).filter(Boolean) as string[]),
]);
function tickFollowUps(include: boolean) {
  includeFollowUps.value = include;
  if (!decides.value) return;
  if (asking) {
    void takeNext(asking.after, asking.want);
    return;
  }
  const held = claims.held.value;
  const heldLeftOut = held !== null && !undecided.value.some((app) => app.id === held);
  if (handedNothing.value || heldLeftOut) void takeNext(held);
}

const heldByOther = computed(() => {
  const holder = current.value?.heldBy?.email;
  return holder && holder.toLowerCase() !== me.value.toLowerCase() ? holder : null;
});

let handing = 0;

let asking: { after: string | null; want: string | null } | null = null;
const handingOut = ref(false);
const waiting = computed(() => saving.value || handingOut.value);

let loads = 0;

watch(
  [() => props.visible, () => props.market?.id],
  async ([visible]) => {
    if (visible && props.market) await loadApplications();
    else if (!visible) claims.release();
  },
  { immediate: true },
);

async function showNamed() {
  const id = props.named;
  if (!id) return;
  if (followingUp.value.some((app) => app.id === id)) includeFollowUps.value = true;
  const waiting = undecided.value.findIndex((app) => app.id === id);
  if (waiting >= 0) {
    if (decides.value) await takeNext(null, id);
    else cursor.value = waiting;
    return;
  }
  if (decides.value) await takeNext(null);
  const app = decided.value.find((reviewedApp) => reviewedApp.id === id);
  if (!app) return;
  reviewedWords.value = app.applicantEmail;
  showingReviewed.value = true;
}

async function takeNext(after: string | null, want: string | null = null) {
  if (!decides.value || !props.market) {
    if (undecided.value.length) cursor.value = (cursor.value + 1) % undecided.value.length;
    return;
  }
  const mine = ++handing;
  asking = { after, want };
  handingOut.value = true;
  try {
    const app = await claims.next(after, includeFollowUps.value, want, mineOnly.value);
    if (app === undefined) return;
    if (app) adopt(app);
    else await read();
    if (mine !== handing) return;
    handedNothing.value = !app;
    handed.value = app ? app.id : null;
    cursor.value = app
      ? Math.max(
          undecided.value.findIndex((a) => a.id === app.id),
          0,
        )
      : 0;
    if (app && dealtSinceRead) {
      asking = null;
      await read().catch(() => null);
      if (mine !== handing) return;
      if (!applications.value.some((a) => a.id === app.id)) adopt(app);
      const at = undecided.value.findIndex((a) => a.id === app.id);
      if (at >= 0) cursor.value = at;
    }
  } catch (err) {
    if (mine !== handing) return;
    errorMessage.value = getApiErrorMessage(err, 'Could not open the next application.');
  } finally {
    if (mine === handing) {
      asking = null;
      handingOut.value = false;
    }
  }
}

function helpOthers() {
  helping.value = true;
  void takeNext(null);
}

async function read(): Promise<string | null> {
  if (!props.market) return null;
  dealtSinceRead = false;
  const fresh = await fetchMarketApplications(props.market.id);
  const up = current.value?.id ?? null;
  applications.value = fresh;
  readAt.value = Date.now();
  refreshError.value = '';
  loadError.value = '';
  return up;
}

async function loadApplications() {
  if (!props.market) return;
  const mine = ++loads;
  loading.value = true;
  errorMessage.value = '';
  loadError.value = '';
  helping.value = false;
  try {
    await read();
    if (mine !== loads) return;
    cursor.value = 0;
    handed.value = null;
    if (props.named) await showNamed();
    else if (decides.value) await takeNext(null);
  } catch (err) {
    if (mine === loads) {
      loadError.value = getApiErrorMessage(err, 'The applications could not be loaded.');
    }
  } finally {
    if (mine === loads) loading.value = false;
  }
}

async function refresh() {
  if (!props.market || refreshing.value || saving.value) return;
  refreshing.value = true;
  let up: string | null;
  try {
    up = await read();
    void useMarketStore().refresh();
  } catch {
    refreshError.value = 'Could not refresh. The list is as it was last read.';
    return;
  } finally {
    refreshing.value = false;
  }
  if (refusedOn.value) return;
  errorMessage.value = '';
  const at = up ? undecided.value.findIndex((app) => app.id === up) : -1;
  if (at >= 0) cursor.value = at;
  else if (keepUpOverWords(up)) return;
  else if (decides.value) await takeNext(null);
  else cursor.value = Math.min(cursor.value, Math.max(undecided.value.length - 1, 0));
}

function keepUpOverWords(up: string | null): boolean {
  const app = applications.value.find((a) => a.id === up);
  if (!app || !noteWriting(app.applicantEmail).unsaved) return false;
  refusedOn.value = app.id;
  errorMessage.value = 'This application changed since you opened it.';
  return true;
}

const freshness = computed<ReviewViewTools['freshness']>(() => ({
  readAt: readAt.value,
  refreshing: refreshing.value || saving.value,
  failed: refreshError.value,
  ready: !loading.value,
}));
defineExpose({ freshness, refresh });

async function settle(app: Application, outcome: VerdictOutcome) {
  if (outcome.kind === 'failed') {
    errorMessage.value = outcome.message;
    return;
  }
  if (outcome.kind === 'changed') {
    refusedOn.value = app.id;
    errorMessage.value = outcome.message;
    return;
  }
  refusedOn.value = null;
  if (decides.value) {
    await takeNext(app.id);
  } else if (cursor.value >= undecided.value.length) {
    cursor.value = Math.max(undecided.value.length - 1, 0);
  }
}

async function decide(app: Application, status: ApplicationStatus) {
  if (!props.market || saving.value) return;
  saving.value = true;
  deciding = app.id;
  errorMessage.value = '';
  const before = { ...app };
  try {
    const outcome = await verdicts.give(app, status);
    offerUndo(before, outcome, status);
    await settle(app, outcome);
  } finally {
    deciding = null;
    saving.value = false;
  }
}

function sayBesideTheCard(words: string) {
  if (!errorMessage.value.includes(words)) {
    errorMessage.value = `${errorMessage.value} ${words}`.trim();
  }
}

async function changeVerdict(app: Application, status: ApplicationStatus, event: Event) {
  if (!props.market || saving.value) return;
  const row = (event.currentTarget as HTMLElement).closest<HTMLElement>('li');
  if (app.id === refusedOn.value) overWords(() => void writeChange(app, status, row));
  else await writeChange(app, status, row);
}

async function writeChange(app: Application, status: ApplicationStatus, row: HTMLElement | null) {
  row?.focus({ preventScroll: true });
  saving.value = true;
  deciding = app.id;
  const before = { ...app };
  try {
    await reviewedChange.submit(
      async () => {
        const outcome = await verdicts.give(app, status);
        offerUndo(before, outcome, status);
        if (outcome.kind !== 'written') throw new Refusal(outcome.message);
        if (app.id === refusedOn.value) {
          errorMessage.value = '';
          await settle(app, outcome);
        }
      },
      {
        late: (answer) => {
          if (answer.ok) return;
          const words = refusalSentence(answer.error) ?? 'The verdict was not saved.';
          sayBesideTheCard(`${app.applicantEmail} was not changed: ${words}`);
        },
      },
    );
  } finally {
    deciding = null;
    saving.value = false;
  }
  await nextTick();
  if (row?.isConnected) (row.querySelector('button') ?? row).focus();
  else if (document.activeElement === document.body) await reviewedDialog.value?.focusInside();
}

function offerUndo(before: Application, outcome: VerdictOutcome, status: ApplicationStatus) {
  if (outcome.kind !== 'written') return;
  undo.offerOne(before, outcome.application, status, outcome.undoSeconds);
}

async function undoLast() {
  if (saving.value) return;
  saving.value = true;
  try {
    const outcome = await undo.undo();
    if (outcome.kind !== 'undone') return;
    const back = outcome.applications[0];
    refusedOn.value = null;
    errorMessage.value = '';
    if (back) await takeNext(null, back.id);
  } finally {
    saving.value = false;
  }
}

function decideCurrent(status: ApplicationStatus) {
  overWords(() => {
    if (current.value) void decide(current.value, status);
  });
}

function takeBack() {
  overWords(() => void undoLast());
}

function setFollowUps(event: Event) {
  const tick = event.target as HTMLInputElement;
  if (tick.checked || current.value?.review.state !== 'follow_up') {
    tickFollowUps(tick.checked);
    return;
  }
  tick.checked = true;
  overWords(() => tickFollowUps(false));
}

function holdKey(key: NonNullable<typeof heldKey>) {
  if (current.value?.id !== deciding) heldKey = key;
}

watch(waiting, (busy) => {
  const key = heldKey;
  if (busy || !key) return;
  heldKey = null;
  if (!props.visible) return;
  if ('undo' in key) {
    if (!dialogOverCard.value && undoOffered.value && !undoRefusal.value) takeBack();
    return;
  }
  const app = current.value;
  const handedOver = app?.id === key.on && claims.held.value === key.on;
  if (!errorMessage.value && handedOver && decidesCurrent.value && !dialogOverCard.value) {
    decideCurrent(key.status);
    return;
  }
  const again = app ? ' Press it again on this card.' : '';
  errorMessage.value = `${errorMessage.value} That key did not count.${again}`.trim();
});

function next() {
  heldKey = null;
  if (refusedOn.value) {
    const after = refusedOn.value;
    refusedOn.value = null;
    errorMessage.value = '';
    void takeNext(after);
    return;
  }
  if (undecided.value.length === 0 && !handedNothing.value) return;
  errorMessage.value = '';
  void takeNext(current.value?.id ?? null);
}

const followUpOpen = ref(false);
const followUp = useDialogSubmit({
  opening: () => followUpOpen.value,
  failure: 'The verdict was not saved.',
});

const dialogOverCard = computed(
  () =>
    followUpOpen.value ||
    choosingHighlights.value ||
    showingReviewed.value ||
    leaving.value ||
    leaveQuestion.value !== null,
);

async function markFollowUp(choice: { ownerEmail: string }) {
  const app = current.value;
  if (!app || saving.value) return;
  saving.value = true;
  deciding = app.id;
  const before = { ...app };
  try {
    await followUp.submit(
      async () => {
        const outcome = await verdicts.markFollowUp(app, choice, noteWriting(app.applicantEmail));
        void loadNotes();
        if (outcome.kind === 'failed') throw new Refusal(outcome.message);
        return outcome;
      },
      {
        done: async (outcome) => {
          followUpOpen.value = false;
          offerUndo(before, outcome, ApplicationStatus.NeedsFollowUp);
          await settle(app, outcome);
        },
      },
    );
  } finally {
    deciding = null;
    saving.value = false;
  }
}

async function reassign(app: Application, ownerEmail: string) {
  if (!props.market || ownerEmail === followedUpBy.value) return;
  errorMessage.value = '';
  const handing = { applicationId: app.id, email: ownerEmail };
  handingOn.value = handing;
  try {
    adopt(await reassignFollowUp(props.market.id, app.id, ownerEmail));
  } catch (err) {
    errorMessage.value = getApiErrorMessage(err, 'Could not hand the follow-up over.');
  } finally {
    if (handingOn.value === handing) handingOn.value = null;
  }
}

function onKey(event: KeyboardEvent) {
  if (!props.visible) return;
  if (dialogOverCard.value) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target as HTMLElement | null;
  if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) {
    return;
  }
  const key = event.key.toLowerCase();
  if (event.repeat && (key === 'a' || key === 'r' || key === 'z')) return;
  if (key === 'z' && undoOffered.value && !undoRefusal.value) {
    event.preventDefault();
    if (saving.value) holdKey({ undo: true });
    else {
      heldKey = null;
      takeBack();
    }
    return;
  }
  if (!current.value) return;
  if (key === 'n') {
    event.preventDefault();
    const nowhere = !refusedOn.value && !anotherToWalk.value;
    const app = current.value;
    if (!nowhere || !app || !noteWriting(app.applicantEmail).unsaved) overWords(next);
    return;
  }
  if (!decidesCurrent.value || (key !== 'a' && key !== 'r' && key !== 's')) return;
  event.preventDefault();
  if (key === 'a' || key === 'r') {
    const status =
      key === 'a' ? ApplicationStatus.ReviewerApproved : ApplicationStatus.ReviewerRejected;
    if (waiting.value) holdKey({ status, on: current.value.id });
    else decideCurrent(status);
  }
  if (key === 's' && current.value.status !== ApplicationStatus.NeedsFollowUp) {
    followUpOpen.value = true;
  }
}

function active() {
  claims.touch();
}

watch(
  () => props.dealt,
  () => void refresh(),
);

watch([() => props.visible, () => props.market?.id, marksHighlights], stopChoosingHighlights);
watch([() => props.visible, () => props.market?.id], stopShowingReviewed);
watch([() => props.visible, () => props.market?.id], () => (followUpOpen.value = false));

watch(highlightsError, (words) => {
  if (!words || choosingHighlights.value) return;
  sayBesideTheCard(words);
  highlightsError.value = '';
});

onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', active);
  window.addEventListener('pointerdown', active);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('keydown', active);
  window.removeEventListener('pointerdown', active);
});

function shareWords(app: Application): string {
  return String(app.formData?.[TABLE_SHARE_ANSWER_KEY] ?? '');
}

function nameOf(app: Application): string {
  return applicantName(app.formData as Record<string, unknown> | undefined);
}

function submittedOn(app: Application): string {
  return getTimestampDate(app.submittedAt);
}
</script>

<template>
  <div v-if="visible && market" class="monitor-panel" data-testid="app-monitor-panel">
    <slot name="lead" />
    <ReadFailed
      v-if="loadError"
      name="applications"
      :message="loadError"
      @retry="loadApplications"
    />
    <p
      v-if="errorMessage && !refusedOn"
      class="error-state"
      data-testid="app-monitor-error"
      role="alert"
    >
      <EmailAddress :words="errorMessage" />
    </p>

    <div v-if="loading" class="loading-state" data-testid="app-monitor-loading">
      Loading applications…
    </div>

    <template v-else-if="applications.length === 0">
      <div v-if="!errorMessage && !loadError" class="empty-state" data-testid="app-monitor-empty">
        No applications received yet.
      </div>
    </template>

    <template v-else>
      <div class="progress-row">
        <span class="progress" data-testid="app-monitor-progress">
          <template v-if="progress">{{ progress }}</template>
          <template v-else-if="followingUp.length">Nothing else waiting</template>
          <template v-else>All {{ applications.length }} reviewed</template>
        </span>
        <label v-if="followingUp.length" class="include-follow-ups">
          <input
            type="checkbox"
            :checked="includeFollowUps"
            data-testid="app-monitor-include-follow-ups"
            @change="setFollowUps"
          />
          Include the {{ followingUp.length }}
          {{ followingUp.length === 1 ? 'follow-up' : 'follow-ups' }}
        </label>
        <span class="counts">
          <span class="tally" data-testid="app-monitor-tally">
            {{ decided.length }} reviewed<template v-if="verdictsStillLegible">
              · {{ approvedCount }} approved · {{ rejectedCount }} rejected</template
            >
          </span>
          <button
            v-if="decided.length"
            ref="reviewedButton"
            type="button"
            class="decided-open"
            data-testid="app-monitor-decided-open"
            @click="showingReviewed = true"
          >
            Show {{ decided.length }} reviewed
          </button>
        </span>
      </div>

      <VerdictUndoLine
        v-if="undoOffered"
        class="monitor-undo"
        :line="undoOffered.line"
        :refusal="undoRefusal"
        :busy="undoing || cardBusy"
        shortcut="Z"
        testid="app-monitor-undo"
        @undo="takeBack"
      />

      <p v-if="nothingToJudge" class="advisory" data-testid="app-monitor-advisory">
        This market's form asks only the essential questions, so every application reads alike and
        there is nothing here to tell applicants apart. The form is frozen for this market, so
        nothing can be added to it now.
      </p>

      <div v-if="current" class="review-card" data-testid="app-monitor-card">
        <div class="card-head">
          <h2 v-if="nameOf(current)" class="app-name" data-testid="app-monitor-name">
            {{ nameOf(current) }}
          </h2>
          <component
            :is="nameOf(current) ? 'span' : 'h2'"
            class="app-email"
            data-testid="app-monitor-email"
          >
            <EmailAddress :words="current.applicantEmail" />
          </component>
          <span :class="statusChip(current.status)" data-testid="app-monitor-status">
            {{ statusLabel(current.status) }}
          </span>
          <span v-if="submittedOn(current)" class="app-date">{{ submittedOn(current) }}</span>
        </div>
        <p v-if="currentReviewer" class="card-reviewer" data-testid="app-monitor-reviewer">
          <EmailAddress :words="currentReviewer" />
        </p>
        <p v-if="heldByOther" class="held-by" data-testid="app-monitor-held-by">
          <EmailAddress :words="`${heldByOther} is looking at this.`" />
        </p>
        <p v-if="refusedOn" class="changed-since" data-testid="app-monitor-changed" role="alert">
          <span><EmailAddress :words="errorMessage" /></span>
          <span
            v-if="verdictGiverLine(current)"
            class="verdict-giver"
            data-testid="app-monitor-changed-giver"
          >
            <EmailAddress :words="`${verdictGiverLine(current)}.`" />
          </span>
        </p>
        <template v-if="current.review.state === 'follow_up'">
          <SearchPicker
            v-if="decides"
            class="follow-up-owner-picker"
            :model-value="followedUpBy"
            :groups="ownerGroups"
            :finds="findsPerson"
            :cap="PEOPLE_CAP"
            holds-choice
            label="Followed up by"
            placeholder="Type an address…"
            testid="app-monitor-follow-up-owner"
            @update:model-value="reassign(current, $event as string)"
          />
          <div v-else class="follow-up-owner">
            <span>Followed up by</span>
            <span class="follow-up-owner-value" data-testid="app-monitor-follow-up-owner">
              {{ current.followUpOwner?.email ?? '-' }}
            </span>
          </div>
        </template>

        <TableShareNotice
          v-if="current.tableShareNotice"
          :notice="current.tableShareNotice"
          :words="shareWords(current)"
          testid="app-monitor-table-share-notice"
          class="card-notice"
        />

        <ApplicationAnswers
          v-model:restOpen="restOpen"
          class="card-answers"
          :leading="leading"
          :rest="rest"
          testid="app-monitor"
        >
          <template #note="{ answer }">
            <AnswerUpdateNote
              :update="updateOf(current, answer.key)"
              :testid="`app-monitor-answer-${answer.key}`"
            />
          </template>
        </ApplicationAnswers>
        <p v-if="!leading.length && !rest.length" class="no-answers">
          This application carries no answers.
        </p>

        <VendorNotes
          v-if="market"
          class="card-notes"
          :marketId="market.id"
          :email="current.applicantEmail"
          :entry="entryFor(current.applicantEmail)"
          :writing="noteWriting(current.applicantEmail)"
          :canWrite="writesNotes"
          :unread="notesUnread"
          :showRequest="false"
          testid="app-monitor-notes"
          @changed="loadNotes"
          @retry="loadNotes"
        />

        <div v-if="marksHighlights" class="choose-highlights">
          <button
            type="button"
            class="choose-highlights-open"
            data-testid="app-monitor-choose-highlights"
            @click="choosingHighlights = true"
          >
            Choose what leads the card
          </button>
        </div>

        <p
          v-if="decides && !decidesCurrent"
          class="change-reason"
          data-testid="app-monitor-card-change-reason"
        >
          {{ changeRefusal }}
        </p>
        <p
          v-if="currentDealtElsewhere"
          class="dealt-warning"
          data-testid="app-monitor-dealt-warning"
        >
          <EmailAddress :words="dealtWarning(currentDealtElsewhere)" />
        </p>
        <div class="card-actions">
          <button
            v-if="decidesCurrent"
            class="btn btn--destructive"
            :disabled="cardBusy"
            @click="decideCurrent(ApplicationStatus.ReviewerRejected)"
            data-testid="app-monitor-reject-button"
          >
            Reject <kbd>R</kbd>
          </button>
          <button
            v-if="decidesCurrent && current.status !== ApplicationStatus.NeedsFollowUp"
            class="btn btn--secondary"
            :disabled="cardBusy"
            @click="followUpOpen = true"
            data-testid="app-monitor-follow-up-button"
          >
            Needs follow-up <kbd>S</kbd>
          </button>
          <button
            class="btn btn--secondary"
            :disabled="cardBusy || (!refusedOn && !anotherToWalk)"
            @click="overWords(next)"
            data-testid="app-monitor-next-button"
          >
            {{ refusedOn ? 'Back to the queue' : 'Next' }} <kbd>N</kbd>
          </button>
          <button
            v-if="decidesCurrent"
            class="btn btn--primary"
            :disabled="cardBusy"
            @click="decideCurrent(ApplicationStatus.ReviewerApproved)"
            data-testid="app-monitor-approve-button"
          >
            Approve <kbd>A</kbd>
          </button>
        </div>
      </div>

      <div v-else-if="shareDone" class="done-state" data-testid="app-monitor-share-done">
        <p class="share-done">Your share is done.</p>
        <p data-testid="app-monitor-share-done-others">{{ othersLeftLine(others.length) }}</p>
        <button
          type="button"
          class="btn btn--secondary"
          data-testid="app-monitor-help-others"
          @click="helpOthers"
        >
          Help with the others
        </button>
      </div>

      <div v-else-if="allHeldElsewhere" class="done-state" data-testid="app-monitor-all-held">
        <p>
          Every application left{{ mineOnly ? ' in your share' : '' }} is open with another
          reviewer<template v-if="holders.length">: {{ holders.join(', ') }}</template
          >.
        </p>
        <button
          type="button"
          class="btn btn--secondary"
          data-testid="app-monitor-look-again"
          @click="takeNext(null)"
        >
          Look again
        </button>
      </div>

      <p v-else class="done-state" data-testid="app-monitor-done">
        <template v-if="followingUp.length">
          Nothing else to review; {{ followingUp.length }}
          {{ followingUp.length === 1 ? 'needs' : 'need' }} a follow-up.
        </template>
        <template v-else>Nothing left to review.</template>
      </p>

      <FollowUpDialog
        :open="followUpOpen"
        :applicantEmail="current?.applicantEmail ?? ''"
        :people="people"
        :me="me"
        :writing="current ? noteWriting(current.applicantEmail) : undefined"
        :unread="notesUnread"
        :writesNotes="writesNotes"
        :submission="followUp"
        @close="followUpOpen = false"
        @confirm="markFollowUp"
        @readNotes="loadNotes"
      />
    </template>

    <AppDialog
      :open="choosingHighlights"
      title="Choose what leads the card"
      testid="choose-highlights"
      size="wide"
      scroll="body"
      fits-content-on-a-phone
      :error="highlightsError"
      @close="stopChoosingHighlights"
    >
      <ReviewHighlights
        :fields="market?.applicationForm?.fields ?? []"
        :essentialOptions="essentialOptions"
        :highlights="highlights"
        @update:highlights="saveHighlights"
      />
      <template #actions>
        <button
          type="button"
          class="btn btn--primary"
          data-testid="choose-highlights-done"
          @click="stopChoosingHighlights"
        >
          Done
        </button>
      </template>
    </AppDialog>

    <AppDialog
      ref="reviewedDialog"
      :open="showingReviewed"
      title="Reviewed applications"
      testid="app-monitor-decided"
      size="wide"
      scroll="body"
      anchored
      :error="reviewedError"
      :submission="reviewedChange"
      @close="stopShowingReviewed"
    >
      <p
        v-if="changeRefusal"
        class="change-reason change-reason--list"
        data-testid="app-monitor-decided-reason"
      >
        {{ changeRefusal }}
      </p>
      <ListFrame
        v-model:words="reviewedWords"
        :items="reviewedRows"
        :finds="findsReviewed"
        :itemKey="applicationKey"
        :noun="REVIEWED_NOUN"
        findLabel="Find by name or address"
        testid="app-monitor-decided-list"
      >
        <template #row="{ item: app }">
          <div
            class="decided-row"
            :class="{ named: app.id === named }"
            data-testid="app-monitor-decided-row"
          >
            <span class="decided-who">
              <span v-if="nameOf(app)" class="app-name" data-testid="app-monitor-decided-name">
                {{ nameOf(app) }}
              </span>
              <span class="app-email" data-testid="app-monitor-decided-email">
                <EmailAddress :words="app.applicantEmail" />
              </span>
            </span>
            <span :class="statusChip(app.status)" data-testid="app-monitor-decided-status">
              {{ statusLabel(app.status) }}
            </span>
            <span
              v-if="givers.get(app.id)"
              class="verdict-giver"
              data-testid="app-monitor-decided-giver"
            >
              <EmailAddress :words="givers.get(app.id) ?? ''" />
            </span>
            <button
              v-if="changes && app.review.state === 'rejected'"
              type="button"
              class="btn btn--secondary btn--compact"
              :disabled="saving"
              data-dialog-not-first
              data-testid="app-monitor-decided-approve-button"
              @click="changeVerdict(app, ApplicationStatus.ReviewerApproved, $event)"
            >
              Approve instead
            </button>
            <button
              v-else-if="changes && isDecided(app)"
              type="button"
              class="btn btn--secondary btn--compact"
              :disabled="saving"
              data-dialog-not-first
              data-testid="app-monitor-decided-reject-button"
              @click="changeVerdict(app, ApplicationStatus.ReviewerRejected, $event)"
            >
              Reject instead
            </button>
          </div>
        </template>
      </ListFrame>
    </AppDialog>
  </div>
</template>

<style scoped>
.monitor-panel {
  padding: var(--space-4) 0;
}

.loading-state,
.empty-state,
.done-state {
  text-align: center;
  padding: var(--space-12);
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.done-state .btn {
  margin-top: var(--space-4);
}

.share-done {
  color: var(--mm-black);
  font-weight: 600;
}

.error-state {
  color: var(--mm-red);
  font-size: var(--text-sm);
  margin-bottom: var(--space-3);
  overflow-wrap: anywhere;
}

.progress-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin-bottom: var(--space-3);
}

.progress {
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
}

.counts {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}

.tally {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.advisory {
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-card);
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-xs);
  line-height: 1.5;
  margin: 0 0 var(--space-4);
}

.review-card {
  border: 1.5px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
  padding: var(--space-4);
  container-type: inline-size;
}

.card-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin-bottom: var(--space-3);
}

.app-email {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.card-head h2 {
  margin: 0;
}

.card-head h2.app-email {
  font-weight: inherit;
}

.app-date {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.changed-since {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  overflow-wrap: anywhere;
  margin: var(--space-2) 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-sm);
  color: var(--mm-text-yellow-on-tint);
}

.card-reviewer {
  margin: calc(-1 * var(--space-2)) 0 var(--space-3);
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  overflow-wrap: anywhere;
}

.dealt-warning {
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-sm);
  color: var(--mm-text-yellow-on-tint);
  overflow-wrap: anywhere;
}

.changed-since .verdict-giver {
  color: inherit;
}

.change-reason {
  margin: var(--space-3) 0 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.change-reason--list {
  margin: 0;
}

.review-card .change-reason {
  color: var(--mm-text-muted-on-beige);
}

.held-by {
  margin: var(--space-2) 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted-on-beige);
}

.include-follow-ups {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-2);
  line-height: var(--target-min);
  margin-left: auto;
  font-size: var(--text-xs);
  color: var(--mm-black);
}

.include-follow-ups input {
  align-self: center;
}

.follow-up-owner {
  display: grid;
  grid-template-columns: auto minmax(0, max-content);
  justify-content: start;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.follow-up-owner-picker {
  max-width: 28rem;
  margin-bottom: var(--space-3);
}

.follow-up-owner-picker :deep(.field-label) {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.follow-up-owner-value {
  color: var(--mm-text-muted-on-beige);
  overflow-wrap: anywhere;
}

.verdict-giver {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.card-answers {
  margin-bottom: var(--space-4);
}

.card-notice {
  margin-bottom: var(--space-3);
}

.no-answers {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  margin: 0 0 var(--space-4);
}

.card-notes {
  margin: 0 0 var(--space-4);
}

.choose-highlights {
  margin: 0 0 var(--space-4);
}

.choose-highlights-open {
  --focus-border-offset: var(--focus-border-width);
  border: none;
  background: none;
  padding: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  cursor: pointer;
  text-decoration: underline;
}

.choose-highlights-open:hover {
  color: var(--mm-black);
}

@media (width <= 640px) {
  .choose-highlights-open {
    min-height: var(--target-min);
  }
}

.card-actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: var(--space-2);
}

@container (width >= 44rem) {
  .card-actions button:only-child {
    justify-self: end;
  }
}

@container (width < 44rem) {
  .card-actions {
    grid-auto-flow: row;
  }
}

.card-actions kbd {
  font-family: var(--font-code);
  font-size: var(--text-xs);
  border: 1px solid color-mix(in srgb, currentColor 60%, transparent);
  border-radius: var(--radius-control);
  padding: 0 var(--space-1);
  margin-left: var(--space-1);
}

.monitor-undo {
  margin-bottom: var(--space-3);
}

.app-name {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.decided-who {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--space-2);
  min-width: 0;
}

.decided-open {
  --focus-border-offset: var(--focus-border-width);
  min-height: var(--target-min);
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  font-size: var(--text-xs);
  color: var(--mm-green);
  text-decoration: underline;
}

.decided-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.decided-row.named {
  border-color: var(--mark);
  outline: 1px solid var(--mark);
}

.decided-row .chip {
  justify-self: end;
}

.decided-row .btn {
  grid-column: 2;
}

@media (width <= 640px) {
  .decided-row .verdict-giver {
    grid-column: 1 / -1;
  }

  .decided-row .btn {
    grid-column: 1 / -1;
    justify-self: start;
  }
}
</style>
